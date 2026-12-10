/** Read-only local discovery. No model requests, credentials, IPC mutations, or process signals. */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { redact } from "./core.mjs";
const exec = promisify(execFile);
const UUID = /[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}/i;
const MAX_FILES = 20000,
  WINDOW = 256 * 1024,
  QUIET_MS = 5 * 60 * 1000;
const safe = (value, max = 1500) =>
  redact(String(value ?? ""), [
    process.env.CODEX_API_KEY,
    process.env.ANTHROPIC_API_KEY,
  ]).slice(0, max);
const stamp = (value) => {
  if (!value) return null;
  const n =
    typeof value === "number"
      ? value < 1e11
        ? value * 1000
        : value
      : Date.parse(value);
  return Number.isFinite(n) ? new Date(n).toISOString() : null;
};
const json = (value) => {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};
const keyFor = (runtime, home, id) =>
  `${runtime}-${createHash("sha256")
    .update(home + "\0" + id)
    .digest("hex")
    .slice(0, 24)}`;
function filesUnder(root, limit = MAX_FILES) {
  const files = [];
  let skipped = 0;
  function visit(dir, depth) {
    if (depth > 8) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (ent.isSymbolicLink()) continue;
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) visit(p, depth + 1);
      else if (ent.name.endsWith(".jsonl")) {
        if (files.length < limit) files.push(p);
        else skipped++;
      }
    }
  }
  visit(root, 0);
  return { files, skipped };
}
function inside(file, roots) {
  let actual;
  try {
    actual = fs.realpathSync(file);
  } catch {
    return false;
  }
  return roots.some((root) => {
    const rel = path.relative(root, actual);
    return (
      rel === "" ||
      (!rel.startsWith(".." + path.sep) &&
        rel !== ".." &&
        !path.isAbsolute(rel))
    );
  });
}
export function readWindow(file, tail = true, bytes = WINDOW) {
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size,
      start = tail ? Math.max(0, size - bytes) : 0,
      buffer = Buffer.alloc(Math.min(bytes, size));
    fs.readSync(fd, buffer, 0, buffer.length, start);
    const text = buffer.toString("utf8");
    const lines = text.split("\n");
    if (start > 0) lines.shift();
    if (start + buffer.length < size) lines.pop();
    return {
      records: lines.map(json).filter(Boolean),
      truncated: start > 0 || size > bytes,
      size,
    };
  } finally {
    fs.closeSync(fd);
  }
}
export function deriveStatus(
  turnStatus,
  owners,
  lastActivity,
  now = Date.now(),
) {
  const age = now - Date.parse(lastActivity),
    fresh = lastActivity && age >= -60000 && age < QUIET_MS;
  if (["completed", "interrupted", "failed"].includes(turnStatus))
    return {
      status: turnStatus === "completed" ? "idle" : turnStatus,
      evidence: `Latest turn: ${turnStatus}.`,
      confidence: "recorded",
    };
  if (
    ["inProgress", "in_progress", "running", "started"].includes(turnStatus)
  ) {
    if (owners.length && fresh)
      return {
        status: "running",
        evidence:
          "Unfinished turn, recent activity, and a live process holding this session.",
        confidence: "corroborated",
      };
    return {
      status: "unknown",
      evidence: owners.length
        ? "Turn is unfinished, but activity is quiet. It may be waiting or still working."
        : "Unfinished turn without a matching live process. It may be interrupted or stale.",
      confidence: "uncertain",
    };
  }
  if (owners.length && fresh)
    return {
      status: "recent",
      evidence:
        "Recent session activity and a live file owner; turn status is unavailable.",
      confidence: "inferred",
    };
  return {
    status: "unknown",
    evidence: "No conclusive current turn status.",
    confidence: "uncertain",
  };
}
export function summarizeItem(item, time, id) {
  if (
    !item ||
    [
      "reasoning",
      "userMessage",
      "functionCallOutput",
      "contextCompaction",
    ].includes(item.type)
  )
    return null;
  let text = "";
  switch (item.type) {
    case "agentMessage":
      if (item.phase === "analysis") return null;
      text = item.text || "";
      break;
    case "commandExecution":
      text = `Command${item.status ? " · " + item.status : ""}: ${item.command || "(command unavailable)"}`;
      break;
    case "mcpToolCall":
      text = `Tool${item.status ? " · " + item.status : ""}: ${item.server ? item.server + "/" : ""}${item.tool || "unknown"}`;
      break;
    case "dynamicToolCall":
      text = `Tool: ${item.tool || item.name || "dynamic tool"}`;
      break;
    case "fileChange":
      text = `File change${item.status ? " · " + item.status : ""}: ${(
        item.changes || []
      )
        .map((c) => c.path)
        .filter(Boolean)
        .join(", ")}`;
      break;
    case "collabAgentToolCall":
      text = `Agent coordination: ${item.tool || "subagent activity"}${item.status ? " · " + item.status : ""}`;
      break;
    case "webSearch":
      text = "Web search";
      break;
    case "imageGeneration":
      text = "Image generation";
      break;
    case "imageView":
      text = "Viewing an image";
      break;
    case "sleep":
      text = "Waiting";
      break;
    case "subAgentActivity":
      text = "Subagent activity";
      break;
    default:
      return null;
  }
  return text
    ? {
        id: String(id || item.id || time),
        type: item.type,
        time: stamp(time),
        message: safe(text),
        status: safe(item.status || "", 40),
      }
    : null;
}
export function parseRollout(records) {
  let meta = {},
    turnStatus = null,
    lastActivity = null,
    turnId = null;
  const events = [];
  for (const record of records) {
    const p = record.payload || {},
      time = stamp(record.timestamp);
    if (time) lastActivity = time;
    if (record.type === "session_meta") meta = p;
    if (record.type === "event_msg") {
      if (["task_started", "turn_started"].includes(p.type)) {
        turnStatus = "inProgress";
        turnId = p.turn_id || turnId;
      }
      if (
        ["task_complete", "task_completed", "turn_completed"].includes(p.type)
      ) {
        turnStatus = "completed";
        turnId = p.turn_id || turnId;
      }
      if (p.type === "turn_aborted") turnStatus = "interrupted";
      if (["item_started", "item_completed"].includes(p.type)) {
        const event = summarizeItem(p.item, time, p.item?.id);
        if (event) events.push(event);
      }
      if (p.type === "agent_message" && p.phase !== "analysis" && p.message)
        events.push({
          id: String(time),
          time,
          type: "agentMessage",
          message: safe(p.message),
        });
    }
    if (
      record.type === "response_item" &&
      ["function_call", "custom_tool_call"].includes(p.type)
    )
      events.push({
        id: p.call_id || String(time),
        time,
        type: "tool",
        message: `Tool: ${safe(p.name || "unknown", 100)}`,
      });
  }
  const dedup = new Map(events.map((e) => [e.id, e]));
  return {
    meta,
    turnStatus,
    turnId,
    lastActivity,
    events: [...dedup.values()].slice(-60).reverse(),
  };
}
export function parseClaude(records) {
  let meta = {},
    turnStatus = null,
    lastActivity = null;
  const events = [];
  for (const r of records) {
    const time = stamp(r.timestamp);
    if (time) lastActivity = time;
    if (r.sessionId) meta = { ...meta, id: r.sessionId };
    if (r.cwd) meta.cwd = r.cwd;
    if (r.isSidechain) meta.child = true;
    if (r.type === "user") turnStatus = "inProgress";
    if (r.type === "assistant") {
      if (
        r.message?.stop_reason === "end_turn" ||
        r.message?.stop_reason === "stop_sequence"
      )
        turnStatus = "completed";
      else if (r.message?.stop_reason === "tool_use") turnStatus = "inProgress";
      for (const [i, b] of (Array.isArray(r.message?.content)
        ? r.message.content
        : []
      ).entries()) {
        // Never expose thinking, reasoning, tool inputs or tool results.
        if (b.type === "text")
          events.push({
            id: `${r.uuid}-${i}`,
            time,
            type: "agentMessage",
            message: safe(b.text),
          });
        if (b.type === "tool_use")
          events.push({
            id: b.id || `${r.uuid}-${i}`,
            time,
            type: "tool",
            message: `Tool: ${safe(b.name, 100)}`,
          });
      }
    }
  }
  return {
    meta,
    turnStatus,
    lastActivity,
    events: events.slice(-60).reverse(),
  };
}
export function parseProcesses(stdout) {
  return stdout
    .split("\n")
    .map((line) => {
      const m = line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.+)$/);
      if (!m) return null;
      const binary = path.basename(m[4]).toLowerCase();
      const runtime = /^(codex|codex\.exe)$/.test(binary)
        ? "codex"
        : /^(claude|claude\.exe)$/.test(binary)
          ? "claude"
          : null;
      return runtime
        ? {
            pid: Number(m[1]),
            ppid: Number(m[2]),
            uid: Number(m[3]),
            runtime,
            executable: safe(m[4], 500),
          }
        : null;
    })
    .filter(Boolean);
}
export function parseOpenFiles(stdout) {
  let pid = null;
  const records = [];
  for (const line of stdout.split("\n")) {
    if (line.startsWith("p")) pid = Number(line.slice(1));
    else if (pid && line.startsWith("n"))
      records.push({ pid, file: line.slice(1) });
  }
  return records;
}
export async function processSnapshot() {
  if (!["darwin", "linux"].includes(process.platform))
    return {
      processes: [],
      files: [],
      warnings: [
        "Process correlation currently supports macOS and Linux only.",
      ],
    };
  const warnings = [];
  let processes = [];
  try {
    const r = await exec("ps", ["-axo", "pid=,ppid=,uid=,comm="], {
      timeout: 5000,
      maxBuffer: 4 * 1024 * 1024,
    });
    processes = parseProcesses(r.stdout).filter(
      (p) => p.uid === process.getuid(),
    );
  } catch {
    warnings.push(
      "Process inventory is unavailable; live status cannot be confirmed.",
    );
  }
  const files = [];
  if (processes.length)
    try {
      const result = await exec(
        "lsof",
        ["-nP", "-Fpn", "-p", processes.map((p) => p.pid).join(",")],
        { timeout: 5000, maxBuffer: 16 * 1024 * 1024 },
      );
      files.push(...parseOpenFiles(result.stdout));
    } catch (e) {
      if (e.stdout) files.push(...parseOpenFiles(e.stdout));
      warnings.push(
        "Open-file process correlation is partial or unavailable (lsof).",
      );
    }
  return { processes, files, warnings };
}
function newest(root, pattern) {
  let files;
  try {
    files = fs.readdirSync(root).filter((f) => pattern.test(f));
  } catch {
    return null;
  }
  files.sort(
    (a, b) =>
      Number(b.match(/_(\d+)\.sqlite$/)?.[1]) -
      Number(a.match(/_(\d+)\.sqlite$/)?.[1]),
  );
  return files[0] ? path.join(root, files[0]) : null;
}
function parentFrom(source) {
  const s = json(source);
  return s?.subagent?.thread_spawn?.parent_thread_id || null;
}
function sourceLabel(source) {
  if (source === "cli") return "CLI";
  if (source === "vscode") return "Desktop / IDE";
  const s = json(source);
  return s?.subagent?.other === "guardian"
    ? "Guardian"
    : s?.subagent
      ? "Subagent"
      : source || "Codex";
}
export class Discovery {
  constructor({
    codexHomes,
    claudeHome,
    processProvider = processSnapshot,
    now = () => Date.now(),
  } = {}) {
    this.homes = [
      ...new Set(
        (
          codexHomes ||
          (process.env.AGENT_WATCH_CODEX_HOMES
            ? process.env.AGENT_WATCH_CODEX_HOMES.split(path.delimiter)
            : [process.env.CODEX_HOME || path.join(os.homedir(), ".codex")])
        )
          .filter(Boolean)
          .map((p) => {
            try {
              return fs.realpathSync(p);
            } catch {
              return path.resolve(p);
            }
          }),
      ),
    ];
    this.claudeHome =
      claudeHome === null
        ? null
        : path.resolve(
            claudeHome ||
              process.env.CLAUDE_CONFIG_DIR ||
              path.join(os.homedir(), ".claude"),
          );
    this.processProvider = processProvider;
    this.now = now;
    this.cache = null;
    this.pending = null;
    this.index = new Map();
    this.fileCache = new Map();
    this.walkCache = new Map();
    this.Database = null;
  }
  async databaseClass() {
    if (!this.Database) {
      const m = await import("node:sqlite");
      this.Database = m.DatabaseSync;
    }
    return this.Database;
  }
  open(file) {
    const db = new this.Database(file, { readOnly: true });
    db.exec("PRAGMA query_only=ON; PRAGMA busy_timeout=250;");
    return db;
  }
  walk(dir) {
    const old = this.walkCache.get(dir);
    if (old && this.now() - old.at < 15000) return old;
    const value = { ...filesUnder(dir), at: this.now() };
    this.walkCache.set(dir, value);
    return value;
  }
  parseFile(file, runtime) {
    const stat = fs.statSync(file),
      old = this.fileCache.get(file);
    if (old && old.size === stat.size && old.mtime === stat.mtimeMs)
      return old.parsed;
    const head = readWindow(file, false, 65536),
      tail = readWindow(file, true),
      parser = runtime === "codex" ? parseRollout : parseClaude;
    const a = parser(head.records),
      b = parser(tail.records);
    const parsed = {
      ...b,
      meta: { ...a.meta, ...b.meta },
      truncated: tail.truncated,
      lastActivity: b.lastActivity || a.lastActivity,
    };
    this.fileCache.set(file, { size: stat.size, mtime: stat.mtimeMs, parsed });
    return parsed;
  }
  async snapshot(force = false) {
    if (!force && this.cache && this.now() - this.cache.at < 2500)
      return this.cache.value;
    if (this.pending) return this.pending;
    this.pending = this.collect().finally(() => (this.pending = null));
    return this.pending;
  }
  async collect() {
    const started = this.now(),
      scan = await this.processProvider(),
      warnings = [...scan.warnings],
      sessions = [],
      sources = [];
    this.index = new Map();
    try {
      await this.databaseClass();
    } catch {
      warnings.push(
        "SQLite discovery needs Node.js 22.13+; only JSONL fallback is available.",
      );
    }
    for (const home of this.homes) {
      if (!fs.existsSync(home)) {
        sources.push({
          runtime: "codex",
          path: home,
          status: "not-found",
          count: 0,
        });
        continue;
      }
      const allowed = [
        path.join(home, "sessions"),
        path.join(home, "archived_sessions"),
      ]
        .filter((p) => fs.existsSync(p))
        .map((p) => fs.realpathSync(p));
      const ownersFor = (id) => [
        ...new Set(
          scan.files
            .filter(
              (f) =>
                f.file.includes(id) &&
                inside(f.file, [fs.realpathSync(home)]) &&
                scan.processes.some(
                  (p) => p.pid === f.pid && p.runtime === "codex",
                ),
            )
            .map((f) => f.pid),
        ),
      ];
      const seen = new Set();
      let db = null,
        hist = null;
      const stateFile = newest(home, /^state_\d+\.sqlite$/),
        historyFile = newest(home, /^thread_history_\d+\.sqlite$/);
      let schema = "rollout-jsonl";
      try {
        if (stateFile && this.Database) {
          db = this.open(stateFile);
          const cols = new Set(
            db
              .prepare("PRAGMA table_info(threads)")
              .all()
              .map((c) => c.name),
          );
          const wanted = [
            "id",
            "rollout_path",
            "title",
            "name",
            "cwd",
            "source",
            "model",
            "tokens_used",
            "archived",
            "updated_at",
            "created_at",
            "sandbox_policy",
            "approval_mode",
            "agent_nickname",
            "agent_role",
            "attached_thread_parent_id",
          ];
          const columns = wanted
            .map((c) => (cols.has(c) ? `"${c}"` : `NULL AS "${c}"`))
            .join(",");
          const rows = db
            .prepare(
              `SELECT ${columns} FROM threads ORDER BY updated_at DESC LIMIT ${MAX_FILES}`,
            )
            .all();
          if (rows.length === MAX_FILES)
            warnings.push(
              `Codex inventory capped at ${MAX_FILES} sessions in ${home}.`,
            );
          if (historyFile)
            try {
              hist = this.open(historyFile);
            } catch {
              warnings.push(`Cannot read turn database in ${home}.`);
            }
          schema = hist ? "sqlite-turns" : "sqlite-index + rollout-jsonl";
          for (const row of rows) {
            let turn = null,
              latest = null;
            try {
              if (hist) {
                turn = hist
                  .prepare(
                    "SELECT turn_id,status,started_at,completed_at FROM thread_turns WHERE thread_id=? ORDER BY rollout_ordinal DESC LIMIT 1",
                  )
                  .get(row.id);
                latest = hist
                  .prepare(
                    "SELECT created_at_ms,completed_at_ms FROM thread_items WHERE thread_id=? ORDER BY rollout_ordinal DESC LIMIT 1",
                  )
                  .get(row.id);
              }
            } catch {
              warnings.push(
                "Unsupported Codex history schema; using rollout fallback.",
              );
              hist?.close();
              hist = null;
            }
            let parsed = null;
            const rollout =
              row.rollout_path && inside(row.rollout_path, allowed)
                ? row.rollout_path
                : null;
            if (!turn && rollout)
              try {
                parsed = this.parseFile(rollout, "codex");
              } catch {}
            const lastActivity =
              stamp(
                Math.max(
                  Number(latest?.created_at_ms || 0),
                  Number(latest?.completed_at_ms || 0),
                  Number(turn?.completed_at || 0) * 1000,
                ),
              ) ||
              parsed?.lastActivity ||
              stamp(row.updated_at);
            const owners = ownersFor(row.id),
              status = deriveStatus(
                turn?.status || parsed?.turnStatus,
                owners,
                lastActivity,
                this.now(),
              );
            const item = {
              id: keyFor("codex", home, row.id),
              sessionId: row.id,
              runtime: "codex",
              name: safe(
                row.name ||
                  row.agent_nickname ||
                  row.title ||
                  "Untitled Codex session",
                160,
              ),
              cwd: safe(row.cwd, 700),
              source: sourceLabel(row.source),
              parentId: row.attached_thread_parent_id || parentFrom(row.source),
              archived: !!row.archived,
              model: safe(row.model, 100),
              tokens: row.tokens_used || 0,
              lastActivity,
              createdAt: stamp(row.created_at),
              turnId: turn?.turn_id || parsed?.turnId || null,
              recordedStatus: turn?.status || parsed?.turnStatus || null,
              owners,
              ...status,
              access: {
                sandbox: safe(row.sandbox_policy, 500),
                approval: safe(row.approval_mode, 100),
              },
              managed: false,
            };
            sessions.push(item);
            seen.add(row.id);
            this.index.set(item.id, {
              runtime: "codex",
              home,
              sessionId: row.id,
              historyFile: hist ? historyFile : null,
              rollout,
              allowed,
            });
          }
        }
      } catch {
        warnings.push(
          `Cannot read Codex index in ${home}; scanning session files instead.`,
        );
      } finally {
        db?.close();
        hist?.close();
      }
      for (const dir of allowed) {
        const walk = this.walk(dir);
        if (walk.skipped)
          warnings.push(
            `${walk.skipped} extra Codex session files were skipped by the scan limit.`,
          );
        for (const file of walk.files) {
          const id = path.basename(file).match(UUID)?.[0];
          if (!id || seen.has(id)) continue;
          try {
            if (!inside(file, allowed)) continue;
            const parsed = this.parseFile(file, "codex"),
              owners = ownersFor(id),
              item = {
                id: keyFor("codex", home, id),
                sessionId: id,
                runtime: "codex",
                name: safe(
                  parsed.meta.agent_nickname || `Codex ${id.slice(0, 8)}`,
                  160,
                ),
                cwd: safe(parsed.meta.cwd, 700),
                source: sourceLabel(
                  typeof parsed.meta.source === "string"
                    ? parsed.meta.source
                    : JSON.stringify(parsed.meta.source),
                ),
                parentId: parentFrom(JSON.stringify(parsed.meta.source)),
                archived: dir.endsWith("archived_sessions"),
                model: null,
                tokens: null,
                lastActivity: parsed.lastActivity,
                createdAt: stamp(parsed.meta.timestamp),
                recordedStatus: parsed.turnStatus,
                owners,
                ...deriveStatus(
                  parsed.turnStatus,
                  owners,
                  parsed.lastActivity,
                  this.now(),
                ),
                access: null,
                managed: false,
              };
            sessions.push(item);
            seen.add(id);
            this.index.set(item.id, {
              runtime: "codex",
              home,
              sessionId: id,
              rollout: file,
              allowed,
            });
          } catch {
            warnings.push("A Codex session file could not be read.");
          }
        }
      }
      sources.push({
        runtime: "codex",
        path: home,
        status: seen.size ? "connected" : "empty",
        count: seen.size,
        format: schema,
      });
    }
    if (this.claudeHome) {
      const dir = path.join(this.claudeHome, "projects");
      let count = 0;
      if (fs.existsSync(dir)) {
        const root = fs.realpathSync(dir),
          walk = this.walk(root);
        if (walk.skipped)
          warnings.push(
            `${walk.skipped} extra Claude session files were skipped.`,
          );
        for (const file of walk.files) {
          if (!inside(file, [root])) continue;
          try {
            const parsed = this.parseFile(file, "claude"),
              id = parsed.meta.id || path.basename(file, ".jsonl"),
              owners = [
                ...new Set(
                  scan.files
                    .filter(
                      (f) =>
                        f.file === file &&
                        scan.processes.some(
                          (p) => p.pid === f.pid && p.runtime === "claude",
                        ),
                    )
                    .map((f) => f.pid),
                ),
              ];
            const child = file.includes(`${path.sep}subagents${path.sep}`);
            const item = {
              id: keyFor("claude", root, file),
              sessionId: id,
              runtime: "claude",
              name: `Claude ${child ? "subagent " : ""}${id.slice(0, 8)}`,
              cwd: safe(parsed.meta.cwd, 700),
              source: child ? "Subagent" : "Claude Code",
              parentId: child
                ? path.basename(path.dirname(path.dirname(file)))
                : null,
              archived: false,
              model: null,
              tokens: null,
              lastActivity: parsed.lastActivity,
              recordedStatus: parsed.turnStatus,
              owners,
              ...deriveStatus(
                parsed.turnStatus,
                owners,
                parsed.lastActivity,
                this.now(),
              ),
              access: null,
              managed: false,
            };
            sessions.push(item);
            this.index.set(item.id, {
              runtime: "claude",
              rollout: file,
              allowed: [root],
            });
            count++;
          } catch {
            warnings.push("A Claude session file could not be read.");
          }
        }
      }
      sources.push({
        runtime: "claude",
        path: dir,
        status: count
          ? "connected"
          : fs.existsSync(dir)
            ? "empty"
            : "not-found",
        count,
        format: "session-jsonl",
      });
    }
    const rank = {
      running: 0,
      recent: 1,
      unknown: 2,
      failed: 3,
      interrupted: 4,
      idle: 5,
    };
    sessions.sort(
      (a, b) =>
        Number(a.archived) - Number(b.archived) ||
        rank[a.status] - rank[b.status] ||
        (Date.parse(b.lastActivity) || 0) - (Date.parse(a.lastActivity) || 0),
    );
    const processList = scan.processes.map((p) => ({
      ...p,
      sessionCount: sessions.filter((s) => s.owners.includes(p.pid)).length,
    }));
    const value = {
      mode: "local",
      collectedAt: new Date(this.now()).toISOString(),
      durationMs: this.now() - started,
      sessions,
      processes: processList,
      sources,
      warnings: [...new Set(warnings)],
      coverage:
        "Current OS user; configured Codex homes and Claude projects. Cloud-only sessions, other users, and unrecognized runtimes are outside this scan.",
      readOnly: true,
    };
    this.cache = { at: this.now(), value };
    return value;
  }
  async events(id) {
    await this.snapshot();
    const source = this.index.get(id);
    if (!source)
      throw Error("Observed session not found. Refresh the inventory.");
    if (source.historyFile && this.Database) {
      let db;
      try {
        db = this.open(source.historyFile);
        const rows = db
          .prepare(
            "SELECT item_id,item_type,created_at_ms,completed_at_ms,item_json FROM thread_items WHERE thread_id=? AND item_type IN ('agentMessage','commandExecution','mcpToolCall','dynamicToolCall','fileChange','collabAgentToolCall','webSearch','imageGeneration','imageView','sleep','subAgentActivity') ORDER BY rollout_ordinal DESC LIMIT 60",
          )
          .all(source.sessionId);
        return {
          events: rows
            .map((r) =>
              summarizeItem(
                json(r.item_json),
                r.completed_at_ms || r.created_at_ms,
                r.item_id,
              ),
            )
            .filter(Boolean),
          source: "Codex history database (read-only)",
          limit: 60,
        };
      } catch {
        /* fallback is explicit below */
      } finally {
        db?.close();
      }
    }
    if (source.rollout && inside(source.rollout, source.allowed)) {
      const parsed = this.parseFile(source.rollout, source.runtime);
      return {
        events: parsed.events,
        source: "Session JSONL tail (read-only)",
        limit: 60,
        truncated: parsed.truncated,
      };
    }
    return {
      events: [],
      source: "History unavailable",
      warning:
        "The recorded session file is missing or outside the configured session roots.",
    };
  }
}
