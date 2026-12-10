#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { archive, restore } from "./archive.mjs";
import { redact } from "./vendor/core.mjs";
const exec = promisify(execFile),
  args = process.argv.slice(2),
  command = args[0] || "help";
const flag = (n, fallback) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : fallback;
};
const configFile = path.resolve(
  flag("--config", path.join(os.homedir(), ".build-desk", "runner.json")),
);
const VERSION = "1.0.0";
function origin(s) {
  const u = new URL(s);
  if (
    u.protocol !== "https:" &&
    !(u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname))
  )
    throw Error("Use HTTPS (HTTP is allowed only on loopback).");
  if (u.username || u.password || u.search || u.hash)
    throw Error("Use the site origin without credentials or query parameters.");
  return u.origin;
}
async function readConfig() {
  const c = JSON.parse(await fs.readFile(configFile, "utf8"));
  c.url = origin(c.url);
  if (!/^bd_[a-f0-9]{64}$/.test(c.token)) throw Error("Invalid runner key.");
  return c;
}
async function api(c, op, b = {}, extra = {}) {
  const res = await fetch(`${c.url}/api/runner/${op}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${c.token}`,
      ...(Buffer.isBuffer(b)
        ? { "Content-Type": "application/zip" }
        : { "Content-Type": "application/json" }),
      ...extra.headers,
    },
    body: Buffer.isBuffer(b) ? b : JSON.stringify(b),
    signal: AbortSignal.timeout(20000),
    redirect: "error",
  });
  const value = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw Error(value.error || `HTTP ${res.status}`);
  return value;
}
async function setup() {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const url = origin(
      flag("--url", "") || (await rl.question("Build Desk HTTPS URL: ")),
    );
    process.stdout.write("Paste your one-time runner key (input hidden): ");
    const output = rl._writeToOutput;
    rl._writeToOutput = () => {};
    const secret = (await rl.question("")).trim();
    rl._writeToOutput = output;
    process.stdout.write("\n");
    if (!/^bd_[a-f0-9]{64}$/.test(secret)) throw Error("Invalid runner key.");
    const workspace = path.resolve(
      flag("--workspace", path.join(os.homedir(), "BuildDesk")),
    );
    await fs.mkdir(path.dirname(configFile), { recursive: true, mode: 0o700 });
    try {
      await fs.access(configFile);
      throw Error(
        "Config already exists. Use a different --config or explicitly remove the old config.",
      );
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    const c = {
      url,
      token: secret,
      workspace,
      observe: args.includes("--observe"),
      codexEnabled: args.includes("--enable-codex"),
      timeoutMinutes: 60,
    };
    await api(c, "heartbeat", {
      platform: os.platform(),
      version: VERSION,
      node: process.version,
      workspace,
      capabilities: ["probe"],
    });
    await fs.writeFile(configFile, JSON.stringify(c, null, 2) + "\n", {
      mode: 0o600,
      flag: "wx",
    });
    console.log(
      `Connected. Configuration saved to ${configFile}\nRun: node runner/index.mjs start\nCodex execution: ${c.codexEnabled ? "enabled using your existing login" : "disabled (probe only; add --enable-codex when starting to enable)"}.\nSession observation: ${c.observe ? "enabled" : "disabled"}.`,
    );
  } finally {
    rl.close();
  }
}
async function codexCheck(bin) {
  try {
    const { stdout } = await exec(bin, ["--version"], {
      timeout: 10000,
      maxBuffer: 10000,
    });
    return stdout.trim();
  } catch {
    return null;
  }
}
function childEnv() {
  return Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      [
        "PATH",
        "HOME",
        "USER",
        "LOGNAME",
        "TMPDIR",
        "TEMP",
        "TMP",
        "SystemRoot",
        "SYSTEMROOT",
        "WINDIR",
        "COMSPEC",
        "PATHEXT",
        "APPDATA",
        "LOCALAPPDATA",
        "USERPROFILE",
        "LANG",
        "LC_ALL",
        "CODEX_HOME",
      ].includes(key),
    ),
  );
}
async function stopChild(child) {
  if (!child?.pid) return;
  if (os.platform() === "win32") {
    await exec("taskkill", ["/pid", String(child.pid), "/t", "/f"]).catch(
      () => {},
    );
  } else {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {}
    setTimeout(() => {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {}
    }, 3000).unref();
  }
}
function escapeHtml(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}
async function runTask(c, task, lease, bin, shutdown) {
  const work = path.join(c.workspace, task.id);
  await fs.mkdir(work, { recursive: true, mode: 0o700 });
  const send = (op, b) => api(c, op, { task_id: task.id, lease, ...b });
  let child,
    cancel = false,
    lost = false,
    busy = false;
  const clean = (s) => redact(String(s), [c.token, lease]).slice(0, 5000);
  const pulse = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      const r = await send("pulse", {});
      if (r.cancel) {
        cancel = true;
        await stopChild(child);
      }
    } catch {
      lost = true;
      await stopChild(child);
    } finally {
      busy = false;
    }
  }, 15000);
  const stop = async () => {
    cancel = true;
    await stopChild(child);
  };
  shutdown.add(stop);
  try {
    if (task.parent_id) {
      const response = await fetch(
        `${c.url}/api/runner/input?task=${encodeURIComponent(task.id)}`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${c.token}`,
            "X-Build-Lease": lease,
          },
          signal: AbortSignal.timeout(20000),
          redirect: "error",
        },
      );
      if (response.ok) {
        const bytes = Buffer.from(await response.arrayBuffer());
        if (bytes.length > 10 * 1024 * 1024)
          throw Error("Previous archive exceeds size limit.");
        const count = await restore(bytes, work);
        await send("event", {
          kind: "info",
          message: `Restored ${count} source files from the previous build.`,
        });
      } else if (response.status === 404) {
        await send("event", {
          kind: "info",
          message:
            "Previous source archive unavailable. Starting from the brief and delivery summary.",
        });
      } else
        throw Error(`Cannot restore previous source: HTTP ${response.status}`);
    }
    await fs.writeFile(
      path.join(work, "BUILD-BRIEF.md"),
      `# ${task.title}\n\n${task.brief}\n\n## Acceptance\n${task.acceptance}\n`,
    );
    await fs.writeFile(
      path.join(work, "AGENTS.md"),
      task.profile.instructions + "\n",
    );
    await send("event", {
      kind: "building",
      message:
        task.mode === "probe"
          ? "Writing and checking a real sample site. No model call."
          : "Starting Codex in this build’s workspace.",
    });
    let summary;
    if (task.mode === "probe") {
      await fs.writeFile(
        path.join(work, "index.html"),
        `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(task.title)}</title><style>body{font:18px/1.6 system-ui;max-width:720px;margin:12vh auto;padding:24px;color:#243831}button{background:#285c47;color:white;border:0;padding:12px 20px;border-radius:8px;font:inherit}small{color:#58665f}</style><small>Built with Build Desk · Connection check</small><h1>${escapeHtml(task.title)}</h1><p>Your runner received the brief, created files, and uploaded this working page.</p><button onclick="this.textContent='It works. Your machine is connected.'">Test this page</button><p>This is a deterministic sample, not an AI implementation of your brief.</p></html>`,
      );
      await fs.writeFile(
        path.join(work, "README.md"),
        "# Connection check\nOpen index.html in your browser. No install, API key, or model call required.\n",
      );
      await send("event", {
        kind: "verifying",
        message:
          "Checking HTML output and creating a downloadable source archive.",
      });
      const html = await fs.readFile(path.join(work, "index.html"), "utf8");
      if (!html.includes("<button") || !html.includes("</html>"))
        throw Error("Sample verification failed.");
      summary =
        "Connection check passed. This machine received the task, wrote a working sample page, verified the output, and uploaded source. Download the ZIP and open index.html. No model was called.";
    } else {
      await exec("git", ["init", "--quiet", work], { timeout: 10000 });
      const output = path.join(work, "delivery.md");
      const prompt = `Implement this build in the current directory. Read BUILD-BRIEF.md and AGENTS.md first. Keep all project writes inside this workspace. Do not read unrelated projects or credentials. Do not install software globally. Do not purchase anything, enable paid APIs, push source, or publish externally unless the brief explicitly authorizes that action and the required credentials are already available through approved tools. Run relevant verification. In your final message explain what works, commands you actually ran, how to run the result, and anything unfinished. Do not claim success for unexecuted tests.`;
      summary = await new Promise((resolve, reject) => {
        let tail = "",
          errorTail = "",
          pending = "",
          events = 0,
          chain = Promise.resolve();
        child = spawn(
          bin,
          [
            "exec",
            "--json",
            "--sandbox",
            "workspace-write",
            "-c",
            'approval_policy="never"',
            "--cd",
            work,
            "--output-last-message",
            output,
            prompt,
          ],
          {
            cwd: work,
            env: childEnv(),
            detached: os.platform() !== "win32",
            stdio: ["ignore", "pipe", "pipe"],
            windowsHide: true,
          },
        );
        const timeout = setTimeout(
          () => {
            cancel = true;
            stopChild(child);
          },
          Math.min(240, Math.max(5, c.timeoutMinutes || 60)) * 60000,
        );
        child.stdout.on("data", (buf) => {
          pending += buf.toString();
          if (pending.length > 200000) pending = pending.slice(-100000);
          let i;
          while ((i = pending.indexOf("\n")) >= 0) {
            const line = pending.slice(0, i);
            pending = pending.slice(i + 1);
            let e;
            try {
              e = JSON.parse(line);
            } catch {
              continue;
            }
            if (e.type === "item.completed" && e.item?.type === "agent_message")
              tail = clean(e.item.text || "");
            if (
              events < 150 &&
              [
                "item.started",
                "item.completed",
                "turn.started",
                "turn.completed",
              ].includes(e.type)
            ) {
              const kind = e.item?.type;
              if (kind === "reasoning") continue;
              const label =
                kind === "command_execution"
                  ? "Running a workspace command"
                  : kind === "file_change"
                    ? "Updating project files"
                    : kind === "agent_message"
                      ? "Codex reported progress"
                      : e.type === "turn.completed"
                        ? "Codex finished its turn"
                        : null;
              if (label) {
                events++;
                chain = chain
                  .then(() => send("event", { kind: "info", message: label }))
                  .catch(() => {});
              }
            }
          }
        });
        child.stderr.on("data", (buf) => {
          errorTail = (errorTail + clean(buf.toString())).slice(-2000);
        });
        child.on("error", (e) => {
          clearTimeout(timeout);
          reject(e);
        });
        child.on("close", async (code) => {
          clearTimeout(timeout);
          await chain;
          if (lost) return reject(Error("Runner lease lost."));
          if (cancel)
            return reject(Error("Execution stopped or time limit reached."));
          if (code !== 0)
            return reject(
              Error(`Codex exited with code ${code}. ${errorTail}`),
            );
          const result = await fs.readFile(output, "utf8").catch(() => tail);
          resolve(
            result ||
              "Codex exited successfully. Inspect the source archive and verify the result.",
          );
        });
      });
      await send("event", {
        kind: "verifying",
        message:
          "Packaging source. Verification details are in the Codex delivery report.",
      });
    }
    if (cancel || lost) throw Error("Execution stopped.");
    const zip = await archive(work);
    await api(c, `artifact?task=${encodeURIComponent(task.id)}`, zip.buffer, {
      headers: { "X-Build-Lease": lease },
    });
    if (zip.skipped.length)
      summary += `\n\nArchive omitted ${zip.skipped.length} dependency, secret-like, oversized, or excluded paths. Full local files remain in the build directory.`;
    await send("finish", { status: "completed", result: clean(summary) });
    console.log(`Completed ${task.id} (${zip.files} archived files).`);
  } catch (e) {
    console.error(clean(e.message));
    if (!lost)
      await send("finish", {
        status: cancel ? "cancelled" : "failed",
        result: clean(e.message),
      }).catch(() => {});
  } finally {
    clearInterval(pulse);
    shutdown.delete(stop);
  }
}
async function start() {
  const c = await readConfig();
  c.codexEnabled = c.codexEnabled || args.includes("--enable-codex");
  c.observe = c.observe || args.includes("--observe");
  const bin = flag("--codex-bin", process.env.BUILD_DESK_CODEX_BIN || "codex");
  const version = await codexCheck(bin);
  const caps = ["probe", ...(c.codexEnabled && version ? ["codex"] : [])];
  await fs.mkdir(c.workspace, { recursive: true, mode: 0o700 });
  let stopped = false,
    discovery;
  const shutdown = new Set();
  for (const s of ["SIGINT", "SIGTERM"])
    process.on(s, () => {
      stopped = true;
      for (const fn of shutdown) fn();
    });
  if (c.observe && os.platform() !== "win32") {
    const { Discovery } = await import("./vendor/discovery.mjs");
    discovery = new Discovery();
  }
  console.log(
    `Build Desk ${VERSION}\nSite: ${c.url}\nWorkspace: ${c.workspace}\nCapabilities: ${caps.join(", ")}\nCodex: ${version || "unavailable — install or repair Codex CLI"}\nObservation: ${discovery ? "enabled" : "disabled or unsupported on native Windows"}`,
  );
  async function heartbeat() {
    let observed = [],
      observation = "Observation disabled.";
    if (discovery) {
      try {
        const snap = await discovery.snapshot();
        observed = snap.sessions
          .filter((s) => !s.archived)
          .slice(0, 100)
          .map((s) => ({
            id: s.id,
            title: s.title || s.name || s.sessionId,
            runtime: s.runtime,
            status: s.status,
            lastActivity: s.lastActivity,
            parentId: s.parentId,
          }));
        observation = `Read-only snapshot; ${snap.sessions.length} sessions found. ${snap.warnings.length} warnings. Status can be unknown.`;
      } catch {
        observation = "Local discovery failed. No status inferred.";
      }
    }
    return api(c, "heartbeat", {
      platform: os.platform(),
      version: VERSION,
      node: process.version,
      workspace: c.workspace,
      codex: version || "unavailable",
      capabilities: caps,
      observed,
      observation,
    });
  }
  while (!stopped) {
    try {
      await heartbeat();
      const { task, lease } = await api(c, "claim");
      if (task) await runTask(c, task, lease, bin, shutdown);
      if (args.includes("--once")) break;
    } catch (e) {
      console.error(redact(e.message, [c.token]));
      if (args.includes("--once")) process.exitCode = 1;
    }
    if (!stopped && !args.includes("--once"))
      await new Promise((r) => setTimeout(r, 5000));
  }
}
async function doctor() {
  const c = await readConfig();
  const version = await codexCheck(
    flag("--codex-bin", process.env.BUILD_DESK_CODEX_BIN || "codex"),
  );
  console.log(
    JSON.stringify(
      {
        version: VERSION,
        node: process.version,
        platform: os.platform(),
        site: c.url,
        workspace: c.workspace,
        codex: version || "not working",
        codexEnabled: c.codexEnabled,
        observe: c.observe,
      },
      null,
      2,
    ),
  );
  await api(c, "heartbeat", {
    platform: os.platform(),
    version: VERSION,
    node: process.version,
    workspace: c.workspace,
    capabilities: ["probe", ...(version && c.codexEnabled ? ["codex"] : [])],
  });
  console.log("Authenticated heartbeat succeeded.");
}
try {
  if (command === "connect") await setup();
  else if (command === "start") await start();
  else if (command === "doctor") await doctor();
  else
    console.log(
      `Build Desk runner ${VERSION}\n\nnode runner/index.mjs connect --url https://YOUR-SITE --workspace /path/to/builds\nnode runner/index.mjs start [--enable-codex] [--observe] [--once]\nnode runner/index.mjs doctor\n\nOptional: --config /path/to/runner.json; --codex-bin /path/to/codex\nRequires Node.js 22.13+. Runner keys are entered interactively and stored locally.\nCodex uses your existing account capacity. No provider API keys are collected.\nObservation sends session titles and status to your private workspace; opt in with --observe.\nWindows: run in WSL2 for Codex and session observation. Native Windows probe mode is supported.`,
    );
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
