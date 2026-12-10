import {
  DEFAULT_PROFILE,
  ACTIVE,
  TERMINAL,
  clean,
  required,
  taskInput,
  publicTask,
  publicMachine,
  now,
  id,
  token,
  hash,
} from "./core.mjs";
const json = (data, status = 200) =>
  Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
const row = (db, sql, ...args) =>
  db
    .prepare(sql)
    .bind(...args)
    .first();
const rows = async (db, sql, ...args) =>
  (
    await db
      .prepare(sql)
      .bind(...args)
      .all()
  ).results;
const run = (db, sql, ...args) =>
  db
    .prepare(sql)
    .bind(...args)
    .run();
async function body(req, max = 32000) {
  if (Number(req.headers.get("content-length")) > max)
    fail("Request is too large.", 413);
  const raw = await req.text();
  if (raw.length > max) fail("Request is too large.", 413);
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value))
      fail("Expected a JSON object.", 400);
    return value;
  } catch {
    fail("Expected JSON.", 400);
  }
}
const event = (db, task, kind, message) =>
  run(
    db,
    "INSERT INTO events(task_id,kind,message,created_at) VALUES(?,?,?,?)",
    task,
    kind,
    clean(message, 5000),
    now(),
  );
async function profile(db, owner) {
  return (
    (await row(
      db,
      "SELECT name,instructions,version FROM profiles WHERE owner=?",
      owner,
    )) || DEFAULT_PROFILE
  );
}
async function recover(db, owner) {
  await run(
    db,
    "UPDATE tasks SET status=CASE WHEN status='cancel_requested' THEN 'cancelled' ELSE 'interrupted' END, result='Runner heartbeat was lost. Review local work before starting another attempt.', finished_at=?,updated_at=? WHERE owner=? AND status IN ('preparing','building','verifying','cancel_requested') AND lease_until < ?",
    now(),
    now(),
    owner,
    now(),
  );
}
async function ownedTask(db, owner, task) {
  const t = await row(
    db,
    "SELECT * FROM tasks WHERE owner=? AND id=?",
    owner,
    task,
  );
  if (!t) fail("Task not found.", 404);
  return t;
}
async function createTask(db, owner, b) {
  const data = taskInput(b);
  const existing = await row(
    db,
    "SELECT * FROM tasks WHERE owner=? AND request_key=?",
    owner,
    data.request_key,
  );
  if (existing) return publicTask(existing);
  const count = await row(
    db,
    "SELECT COUNT(*) AS n FROM tasks WHERE owner=?",
    owner,
  );
  if (count.n >= 1000)
    fail(
      "Workspace limit reached: 1,000 builds. Export and delete older builds first.",
      429,
    );
  if (
    data.target &&
    !(await row(
      db,
      "SELECT id FROM machines WHERE id=? AND owner=? AND revoked=0",
      data.target,
      owner,
    ))
  )
    fail("Selected machine is unavailable.", 400);
  const task = id();
  await run(
    db,
    "INSERT OR IGNORE INTO tasks(id,owner,request_key,title,brief,acceptance,mode,target,status,profile,created_at,updated_at,parent_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
    task,
    owner,
    data.request_key,
    data.title,
    data.brief,
    data.acceptance,
    data.mode,
    data.target,
    b.draft ? "draft" : "queued",
    JSON.stringify(await profile(db, owner)),
    now(),
    now(),
    b.parent_id || null,
  );
  const saved = await row(
    db,
    "SELECT * FROM tasks WHERE owner=? AND request_key=?",
    owner,
    data.request_key,
  );
  if (saved.id === task)
    await event(
      db,
      task,
      b.draft ? "draft" : "queued",
      b.draft
        ? "Idea saved as a draft."
        : "Build queued. Waiting for an eligible connected machine.",
    );
  return publicTask(saved);
}
async function action(db, owner, task, action, b = {}) {
  const t = await ownedTask(db, owner, task);
  if (action === "cancel") {
    if (!TERMINAL.includes(t.status)) {
      const next = ACTIVE.includes(t.status) ? "cancel_requested" : "cancelled";
      await run(
        db,
        "UPDATE tasks SET status=?,updated_at=? WHERE id=? AND owner=? AND status=?",
        next,
        now(),
        task,
        owner,
        t.status,
      );
      await event(
        db,
        task,
        next,
        next === "cancelled"
          ? "Build cancelled."
          : "Stop requested. Waiting for the runner to acknowledge.",
      );
    }
    return { ok: true };
  }
  if (action === "queue") {
    if (t.status !== "draft") fail("Only a draft can be queued.", 409);
    await run(
      db,
      "UPDATE tasks SET status='queued',updated_at=? WHERE id=? AND owner=? AND status='draft'",
      now(),
      task,
      owner,
    );
    await event(db, task, "queued", "Draft queued for execution.");
    return { ok: true };
  }
  if (action === "retry") {
    if (!TERMINAL.includes(t.status))
      fail("Stop the current build before starting a new attempt.", 409);
    return createTask(db, owner, {
      ...t,
      request_key: required(b.request_key, "Request key", 120),
      parent_id: task,
    });
  }
  if (action === "followup") {
    const note = required(b.message, "Follow-up", 8000);
    return createTask(db, owner, {
      title: `Follow-up: ${t.title}`.slice(0, 120),
      brief: `Original brief:\n${t.brief}\n\nPrevious delivery:\n${t.result.slice(0, 4000)}\n\nNew request:\n${note}\n\nThis is a new isolated workspace. The runner restores the previous source archive when available. Check the local files before making changes. If source is unavailable, report that limitation.`,
      acceptance: t.acceptance,
      mode: t.mode,
      target: t.target,
      request_key: required(b.request_key, "Request key", 120),
      parent_id: task,
    });
  }
  fail("Unknown action.", 404);
}
async function enroll(db, owner, name) {
  const n = await row(
    db,
    "SELECT COUNT(*) AS n FROM machines WHERE owner=? AND revoked=0",
    owner,
  );
  if (n.n >= 20) fail("Up to 20 machines per workspace.", 429);
  const secret = token(),
    machine = id();
  await run(
    db,
    "INSERT INTO machines(id,owner,name,token_hash,created_at) VALUES(?,?,?,?,?)",
    machine,
    owner,
    required(name, "Machine name", 80),
    await hash(secret),
    now(),
  );
  return { id: machine, token: secret };
}
export async function handle(request, env) {
  try {
    return await route(request, env);
  } catch (e) {
    if (!e.status) console.error("Build Desk request failed:", e.message);
    return json(
      {
        error: e.status
          ? e.message
          : "The request could not be completed. Please retry.",
      },
      e.status || 500,
    );
  }
}
async function route(req, env) {
  const url = new URL(req.url),
    path = url.pathname,
    db = env.DB,
    method = req.method;
  if (path === "/api/health")
    return json({ ok: true, product: "Build Desk", version: "1.0.0" });
  if (method !== "GET" && method !== "HEAD") {
    const origin = req.headers.get("origin");
    if (origin && origin !== url.origin)
      fail("Cross-origin writes are not allowed.", 403);
    if (req.headers.get("sec-fetch-site") === "cross-site")
      fail("Cross-site writes are not allowed.", 403);
  }
  const owner = req.headers.get("oai-authenticated-user-id");
  if (path === "/mcp") return mcp(req, db, owner);
  if (path.startsWith("/api/runner/")) return runner(req, env, url);
  if (path === "/api/me")
    return json({
      user: owner
        ? {
            id: owner,
            email: req.headers.get("oai-authenticated-user-email") || "",
            name: decodeURIComponent(
              req.headers.get("oai-authenticated-user-full-name") || "",
            ),
          }
        : null,
    });
  if (!owner) fail("Sign in to use your private workspace.", 401);
  if (path === "/api/workspace" && method === "GET") {
    await recover(db, owner);
    return json({
      profile: await profile(db, owner),
      machines: (
        await rows(
          db,
          "SELECT * FROM machines WHERE owner=? ORDER BY created_at DESC",
          owner,
        )
      ).map(publicMachine),
      tasks: (
        await rows(
          db,
          "SELECT * FROM tasks WHERE owner=? ORDER BY created_at DESC LIMIT 200",
          owner,
        )
      ).map(publicTask),
      server_time: now(),
      task_limit: 200,
    });
  }
  if (path === "/api/profile" && method === "PUT") {
    const b = await body(req);
    const name = required(b.name, "Profile name", 80),
      instructions = required(b.instructions, "Instructions", 12000);
    await run(
      db,
      "INSERT INTO profiles(owner,name,instructions,version,updated_at) VALUES(?,?,?,1,?) ON CONFLICT(owner) DO UPDATE SET name=excluded.name,instructions=excluded.instructions,version=profiles.version+1,updated_at=excluded.updated_at",
      owner,
      name,
      instructions,
      now(),
    );
    return json(await profile(db, owner));
  }
  if (path === "/api/machines" && method === "POST") {
    const b = await body(req);
    const n = await row(
      db,
      "SELECT COUNT(*) AS n FROM machines WHERE owner=? AND revoked=0",
      owner,
    );
    if (n.n >= 20) fail("Up to 20 connected machines per workspace.", 429);
    return json(await enroll(db, owner, b.name), 201);
  }
  const machineMatch = path.match(/^\/api\/machines\/([^/]+)$/);
  if (machineMatch && method === "PATCH") {
    const b = await body(req),
      m = await row(
        db,
        "SELECT * FROM machines WHERE id=? AND owner=?",
        machineMatch[1],
        owner,
      );
    if (!m) fail("Machine not found.", 404);
    if (b.revoke) {
      await run(
        db,
        "UPDATE machines SET revoked=1,enabled=0 WHERE id=? AND owner=?",
        m.id,
        owner,
      );
      await run(
        db,
        "UPDATE tasks SET status='cancel_requested',updated_at=? WHERE machine_id=? AND owner=? AND status IN ('preparing','building','verifying')",
        now(),
        m.id,
        owner,
      );
    } else {
      await run(
        db,
        "UPDATE machines SET enabled=?,name=? WHERE id=? AND owner=?",
        typeof b.enabled === "boolean" ? Number(b.enabled) : m.enabled,
        b.name ? required(b.name, "Name", 80) : m.name,
        m.id,
        owner,
      );
    }
    return json({ ok: true });
  }
  if (path === "/api/tasks" && method === "POST")
    return json(await createTask(db, owner, await body(req)), 201);
  if (path === "/api/export" && method === "GET") {
    return json({
      exported_at: new Date().toISOString(),
      profile: await profile(db, owner),
      machines: (
        await rows(db, "SELECT * FROM machines WHERE owner=?", owner)
      ).map(publicMachine),
      tasks: (
        await rows(
          db,
          "SELECT * FROM tasks WHERE owner=? ORDER BY created_at DESC",
          owner,
        )
      ).map(publicTask),
    });
  }
  const tm = path.match(/^\/api\/tasks\/([^/]+)(?:\/(\w+))?$/);
  if (tm) {
    const t = await ownedTask(db, owner, tm[1]);
    if (method === "GET" && !tm[2])
      return json({
        task: publicTask(t),
        events: await rows(
          db,
          "SELECT id,kind,message,created_at FROM events WHERE task_id=? ORDER BY id DESC LIMIT 150",
          t.id,
        ),
      });
    if (method === "GET" && tm[2] === "artifact") {
      if (!t.artifact_key) fail("No source archive was uploaded.", 404);
      const file = await env.BUCKET.get(t.artifact_key);
      if (!file) fail("Archive not found.", 404);
      return new Response(file.body, {
        headers: {
          "Content-Type": "application/zip",
          "Content-Disposition": `attachment; filename="build-${t.id}.zip"`,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    if (method === "POST")
      return json(await action(db, owner, t.id, tm[2], await body(req)));
    if (method === "DELETE") {
      if (ACTIVE.includes(t.status) || t.status === "queued")
        fail("Stop this build before deleting it.", 409);
      if (t.artifact_key) await env.BUCKET.delete(t.artifact_key);
      await db.batch([
        db.prepare("DELETE FROM events WHERE task_id=?").bind(t.id),
        db
          .prepare("DELETE FROM tasks WHERE id=? AND owner=?")
          .bind(t.id, owner),
      ]);
      return json({ ok: true });
    }
  }
  fail("Not found.", 404);
}
async function runner(req, env, url) {
  const db = env.DB,
    secret = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!secret) fail("Runner token required.", 401);
  const m = await row(
    db,
    "SELECT * FROM machines WHERE token_hash=? AND revoked=0",
    await hash(secret),
  );
  if (!m) fail("Runner token revoked or invalid.", 401);
  if (req.method !== "POST") fail("POST required.", 405);
  const operation = url.pathname.slice("/api/runner/".length);
  if (operation === "heartbeat") {
    const b = await body(req, 120000);
    const caps = Array.isArray(b.capabilities)
      ? b.capabilities.filter((x) => ["probe", "codex"].includes(x))
      : ["probe"];
    const observed = Array.isArray(b.observed)
      ? b.observed.slice(0, 100).map((s) => ({
          id: clean(s.id, 100),
          title: clean(s.title, 200),
          runtime: clean(s.runtime, 30),
          status: [
            "running",
            "recent",
            "unknown",
            "failed",
            "interrupted",
            "idle",
          ].includes(s.status)
            ? s.status
            : "unknown",
          lastActivity: clean(s.lastActivity, 50),
          parentId: clean(s.parentId, 100),
        }))
      : [];
    await run(
      db,
      "UPDATE machines SET last_seen=?,platform=?,capabilities=?,details=?,observed=? WHERE id=?",
      now(),
      clean(b.platform, 30),
      JSON.stringify(caps),
      JSON.stringify({
        version: clean(b.version, 30),
        node: clean(b.node, 30),
        workspace: clean(b.workspace, 250),
        codex: clean(b.codex, 150),
        observation: clean(b.observation, 300),
        observed_at: now(),
      }),
      JSON.stringify(observed),
      m.id,
    );
    return json({ ok: true, enabled: !!m.enabled });
  }
  if (operation === "claim") {
    if (!m.enabled) return json({ task: null });
    await recover(db, m.owner);
    const secret = token(),
      lease = await hash(secret);
    const caps = JSON.parse(m.capabilities);
    const t = await row(
      db,
      `UPDATE tasks SET machine_id=?,status='preparing',lease_hash=?,lease_until=?,started_at=?,updated_at=?,attempt=attempt+1 WHERE id=(SELECT id FROM tasks WHERE owner=? AND status='queued' AND (target IS NULL OR target=?) AND mode IN (${caps.map(() => "?").join(",") || "''"}) ORDER BY created_at LIMIT 1) AND NOT EXISTS(SELECT 1 FROM tasks WHERE machine_id=? AND status IN ('preparing','building','verifying','cancel_requested')) RETURNING *`,
      m.id,
      lease,
      now() + 90000,
      now(),
      now(),
      m.owner,
      m.id,
      ...caps,
      m.id,
    );
    if (t)
      await event(
        db,
        t.id,
        "preparing",
        `Claimed by ${m.name}. Preparing an isolated project directory.`,
      );
    return json({ task: t ? publicTask(t) : null, lease: t ? secret : null });
  }
  if (operation === "input") {
    const t = await runnerTask(
      db,
      m,
      url.searchParams.get("task"),
      req.headers.get("x-build-lease"),
    );
    if (!t.parent_id)
      return json({ error: "No previous source archive." }, 404);
    const parent = await ownedTask(db, m.owner, t.parent_id);
    if (!parent.artifact_key)
      return json({ error: "Previous build has no source archive." }, 404);
    const file = await env.BUCKET.get(parent.artifact_key);
    if (!file) return json({ error: "Previous archive unavailable." }, 404);
    return new Response(file.body, {
      headers: {
        "Content-Type": "application/zip",
        "Cache-Control": "private, no-store",
      },
    });
  }
  if (operation === "artifact") {
    const task = url.searchParams.get("task"),
      lease = req.headers.get("x-build-lease"),
      t = await runnerTask(db, m, task, lease);
    if (!env.BUCKET) fail("Artifact storage unavailable.", 503);
    if (Number(req.headers.get("content-length")) > 10 * 1024 * 1024)
      fail("Archive exceeds 10 MiB.", 413);
    const reader = req.body?.getReader();
    if (!reader) fail("Archive required.");
    const chunks = [];
    let total = 0;
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > 10 * 1024 * 1024) {
        await reader.cancel();
        fail("Archive exceeds 10 MiB.", 413);
      }
      chunks.push(part.value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    if (bytes.byteLength > 10 * 1024 * 1024 || bytes.byteLength < 4)
      fail("Archive must be between 4 bytes and 10 MiB.", 413);
    if (new Uint8Array(bytes)[0] !== 80 || new Uint8Array(bytes)[1] !== 75)
      fail("Expected a ZIP archive.", 400);
    const key = `${m.owner}/${t.id}/${id()}.zip`;
    await env.BUCKET.put(key, bytes, {
      httpMetadata: { contentType: "application/zip" },
    });
    const result = await run(
      db,
      "UPDATE tasks SET artifact_key=?,artifact_size=? WHERE id=? AND lease_hash=? AND lease_until>=? AND status IN ('preparing','building','verifying')",
      key,
      bytes.byteLength,
      t.id,
      t.lease_hash,
      now(),
    );
    if (!result.meta.changes) {
      await env.BUCKET.delete(key);
      fail("Execution lease expired.", 409);
    }
    if (t.artifact_key) await env.BUCKET.delete(t.artifact_key);
    return json({ ok: true, size: bytes.byteLength });
  }
  const b = await body(req);
  const t = await runnerTask(db, m, b.task_id, b.lease, true);
  if (operation === "pulse") {
    await run(
      db,
      "UPDATE tasks SET lease_until=?,updated_at=? WHERE id=? AND lease_hash=? AND lease_until>=?",
      now() + 90000,
      now(),
      t.id,
      t.lease_hash,
      now(),
    );
    await run(db, "UPDATE machines SET last_seen=? WHERE id=?", now(), m.id);
    return json({ cancel: t.status === "cancel_requested", ok: true });
  }
  if (operation === "event") {
    if (!["preparing", "building", "verifying", "info"].includes(b.kind))
      fail("Unsupported event kind.");
    const message = required(b.message, "Message", 5000);
    const c = await row(
      db,
      "SELECT COUNT(*) AS n FROM events WHERE task_id=?",
      t.id,
    );
    if (c.n < 600) await event(db, t.id, b.kind, message);
    if (b.kind !== "info" && t.status !== "cancel_requested")
      await run(
        db,
        "UPDATE tasks SET status=?,updated_at=? WHERE id=? AND status IN ('preparing','building','verifying')",
        b.kind,
        now(),
        t.id,
      );
    return json({ ok: true, cancel: t.status === "cancel_requested" });
  }
  if (operation === "finish") {
    if (!TERMINAL.includes(b.status)) fail("Unsupported final state.");
    const status = t.status === "cancel_requested" ? "cancelled" : b.status;
    const result = await run(
      db,
      "UPDATE tasks SET status=?,result=?,finished_at=?,updated_at=?,lease_hash=NULL,lease_until=NULL WHERE id=? AND lease_hash=? AND lease_until>=?",
      status,
      clean(b.result, 16000),
      now(),
      now(),
      t.id,
      t.lease_hash,
      now(),
    );
    if (!result.meta.changes) fail("Execution lease expired.", 409);
    await event(db, t.id, status, clean(b.result, 5000) || status);
    return json({ ok: true });
  }
  fail("Unknown runner operation.", 404);
}
async function runnerTask(db, m, task, lease, allowCancel = false) {
  if (!lease || !task) fail("Task and lease required.", 400);
  const t = await row(
    db,
    "SELECT * FROM tasks WHERE id=? AND owner=? AND machine_id=? AND lease_hash=?",
    task,
    m.owner,
    m.id,
    await hash(lease),
  );
  if (
    !t ||
    t.lease_until < now() ||
    !ACTIVE.includes(t.status) ||
    (!allowCancel && t.status === "cancel_requested")
  )
    fail("Execution lease expired or cancelled.", 409);
  return t;
}
const TOOL_DEFINITIONS = [
  {
    name: "build_desk_connect_machine",
    description:
      "Create a scoped runner key for the user’s own machine, only when they ask to connect one. The key is shown once; save it only in the local runner configuration, never in source or public messages.",
    inputSchema: {
      type: "object",
      properties: { name: { type: "string" } },
      required: ["name"],
      additionalProperties: false,
    },
  },
  {
    name: "build_desk_status",
    description:
      "List your connected machines, build tasks, and observed agents. Includes last-seen evidence. Does not execute anything.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "build_desk_create",
    description:
      "Create a build or draft using your saved Build Profile. Queue only when the user explicitly asks to build. Codex runs consume the selected machine’s configured Codex capacity. Probe creates a deterministic sample without model usage.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        brief: { type: "string" },
        acceptance: { type: "string" },
        mode: { type: "string", enum: ["codex", "probe"] },
        target: {
          type: "string",
          description: "Optional machine ID; omit for automatic routing.",
        },
        draft: { type: "boolean" },
        request_key: {
          type: "string",
          description:
            "Unique idempotency key. Reuse this key on uncertain retries.",
        },
      },
      required: ["title", "brief", "request_key"],
      additionalProperties: false,
    },
  },
  {
    name: "build_desk_inspect",
    description:
      "Read a build’s result, recent events, and artifact availability.",
    inputSchema: {
      type: "object",
      properties: { task_id: { type: "string" } },
      required: ["task_id"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "build_desk_cancel",
    description:
      "Request cancellation of one build. Does not undo files or completed external effects.",
    inputSchema: {
      type: "object",
      properties: { task_id: { type: "string" } },
      required: ["task_id"],
      additionalProperties: false,
    },
    annotations: { destructiveHint: true },
  },
  {
    name: "build_desk_profile",
    description: "Read your current reusable build instructions and version.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
];
async function mcp(req, db, owner) {
  if (req.method !== "POST")
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  const b = await body(req);
  const reply = (result) => json({ jsonrpc: "2.0", id: b.id ?? null, result });
  if (b.method === "server/discover")
    return reply({
      supportedVersions: ["2026-07-28"],
      capabilities: { tools: {} },
    });
  if (b.method === "initialize")
    return reply({
      protocolVersion: b.params?.protocolVersion || "2025-03-26",
      capabilities: { tools: {} },
      serverInfo: { name: "build-desk", version: "1.0.0" },
    });
  if (b.method?.startsWith("notifications/"))
    return new Response(null, { status: 202 });
  if (b.method === "ping") return reply({});
  if (b.method === "tools/list") return reply({ tools: TOOL_DEFINITIONS });
  if (b.method !== "tools/call")
    return json({
      jsonrpc: "2.0",
      id: b.id ?? null,
      error: { code: -32601, message: "Method not found" },
    });
  try {
    if (!owner)
      fail(
        "Sign in and connect the Build Desk plugin to access your workspace.",
        401,
      );
    const a = b.params?.arguments || {},
      name = b.params?.name;
    let result;
    if (name === "build_desk_status") {
      await recover(db, owner);
      result = {
        machines: (
          await rows(db, "SELECT * FROM machines WHERE owner=?", owner)
        ).map(publicMachine),
        tasks: (
          await rows(
            db,
            "SELECT * FROM tasks WHERE owner=? ORDER BY created_at DESC LIMIT 30",
            owner,
          )
        ).map(publicTask),
      };
    } else if (name === "build_desk_connect_machine")
      result = await enroll(db, owner, a.name);
    else if (name === "build_desk_create")
      result = await createTask(db, owner, a);
    else if (name === "build_desk_inspect") {
      result = {
        task: publicTask(await ownedTask(db, owner, a.task_id)),
        events: await rows(
          db,
          "SELECT kind,message,created_at FROM events WHERE task_id=? ORDER BY id DESC LIMIT 50",
          a.task_id,
        ),
      };
    } else if (name === "build_desk_cancel")
      result = await action(db, owner, a.task_id, "cancel");
    else if (name === "build_desk_profile") result = await profile(db, owner);
    else fail("Unknown tool.");
    return reply({ content: [{ type: "text", text: JSON.stringify(result) }] });
  } catch (e) {
    return reply({
      content: [
        { type: "text", text: e.status ? e.message : "Request failed." },
      ],
      isError: true,
    });
  }
}
