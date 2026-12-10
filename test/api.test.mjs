import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import { handle } from "../lib/api.mjs";
import { hash } from "../lib/core.mjs";
let sqlite, env;
function database(sqlite) {
  return {
    prepare(sql) {
      let args = [];
      return {
        bind(...a) {
          args = a;
          return this;
        },
        async first() {
          return sqlite.prepare(sql).get(...args) || null;
        },
        async all() {
          return { results: sqlite.prepare(sql).all(...args) };
        },
        async run() {
          const r = sqlite.prepare(sql).run(...args);
          return { meta: { changes: Number(r.changes) } };
        },
      };
    },
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const out = [];
        for (const s of statements) out.push(await s.run());
        sqlite.exec("COMMIT");
        return out;
      } catch (e) {
        sqlite.exec("ROLLBACK");
        throw e;
      }
    },
  };
}
beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  sqlite.exec(
    fs
      .readFileSync(
        new URL("../drizzle/0000_initial.sql", import.meta.url),
        "utf8",
      )
      .replaceAll("--> statement-breakpoint", ""),
  );
  const objects = new Map();
  env = {
    DB: database(sqlite),
    BUCKET: {
      async put(k, v) {
        objects.set(k, v);
      },
      async get(k) {
        return objects.has(k) ? { body: objects.get(k) } : null;
      },
      async delete(k) {
        objects.delete(k);
      },
    },
  };
});
afterEach(() => sqlite.close());
async function request(
  path,
  body,
  owner = "alice",
  headers = {},
  method = body === undefined ? "GET" : "POST",
) {
  const res = await handle(
    new Request(`https://test.local${path}`, {
      method,
      headers: {
        ...(owner ? { "oai-authenticated-user-id": owner } : {}),
        "Content-Type": "application/json",
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
  );
  return { status: res.status, data: await res.json() };
}
async function machine(owner = "alice") {
  const r = await request("/api/machines", { name: "Test Mac" }, owner);
  assert.equal(r.status, 201);
  const headers = { authorization: `Bearer ${r.data.token}` };
  await request(
    "/api/runner/heartbeat",
    { platform: "darwin", capabilities: ["probe", "codex"] },
    null,
    headers,
  );
  return { ...r.data, headers };
}
async function task(owner = "alice", extra = {}) {
  return (
    await request(
      "/api/tasks",
      {
        title: "Test build",
        brief: "Create a useful app",
        request_key: crypto.randomUUID(),
        mode: "probe",
        ...extra,
      },
      owner,
    )
  ).data;
}
test("private workspace requires identity; discovery stays public", async () => {
  assert.equal((await request("/api/workspace", undefined, null)).status, 401);
  const r = await request("/mcp", { id: 1, method: "tools/list" }, null);
  assert.ok(r.data.result.tools.length >= 5);
  const call = await request(
    "/mcp",
    { id: 2, method: "tools/call", params: { name: "build_desk_status" } },
    null,
  );
  assert.equal(call.data.result.isError, true);
});
test("owner cannot read, cancel, or download another owner task", async () => {
  const t = await task("alice");
  for (const [path, b] of [
    [`/api/tasks/${t.id}`, undefined],
    [`/api/tasks/${t.id}/cancel`, {}],
    [`/api/tasks/${t.id}/artifact`, undefined],
  ])
    assert.equal((await request(path, b, "bob")).status, 404);
});
test("task creation is idempotent and snapshots profile", async () => {
  const t = await task("alice", { request_key: "same" });
  const second = await task("alice", { request_key: "same" });
  assert.equal(t.id, second.id);
  await request(
    "/api/profile",
    { name: "New profile", instructions: "Changed instructions" },
    "alice",
    {},
    "PUT",
  );
  const result = await request(`/api/tasks/${t.id}`);
  assert.equal(result.data.task.profile.name, "Product builder");
  assert.equal((await request("/api/workspace")).data.tasks.length, 1);
});
test("one machine cannot claim two concurrent tasks; another machine can", async () => {
  const m = await machine(),
    m2 = await machine();
  await task();
  await task();
  const [a, b] = await Promise.all([
    request("/api/runner/claim", {}, null, m.headers),
    request("/api/runner/claim", {}, null, m.headers),
  ]);
  assert.equal([a, b].filter((r) => r.data.task).length, 1);
  assert.ok(
    (await request("/api/runner/claim", {}, null, m2.headers)).data.task,
  );
});
test("machine routing respects target and capability", async () => {
  const m = await machine(),
    other = await machine("bob");
  await task("alice", { target: m.id });
  assert.equal(
    (await request("/api/runner/claim", {}, null, other.headers)).data.task,
    null,
  );
  const claim = await request("/api/runner/claim", {}, null, m.headers);
  assert.ok(claim.data.task);
  assert.equal(claim.data.task.machine_id, m.id);
});
test("paused machine cannot claim; revocation invalidates key", async () => {
  const m = await machine();
  await task();
  await request(
    `/api/machines/${m.id}`,
    { enabled: false },
    "alice",
    {},
    "PATCH",
  );
  assert.equal(
    (await request("/api/runner/claim", {}, null, m.headers)).data.task,
    null,
  );
  await request(
    `/api/machines/${m.id}`,
    { revoke: true },
    "alice",
    {},
    "PATCH",
  );
  assert.equal(
    (await request("/api/runner/heartbeat", {}, null, m.headers)).status,
    401,
  );
});
test("cancel is acknowledged by runner and completion cannot override it", async () => {
  const m = await machine(),
    t = await task(),
    c = (await request("/api/runner/claim", {}, null, m.headers)).data;
  await request(`/api/tasks/${t.id}/cancel`, {});
  const b = { task_id: t.id, lease: c.lease };
  assert.equal(
    (await request("/api/runner/pulse", b, null, m.headers)).data.cancel,
    true,
  );
  await request(
    "/api/runner/finish",
    { ...b, status: "completed", result: "finished" },
    null,
    m.headers,
  );
  assert.equal(
    (await request(`/api/tasks/${t.id}`)).data.task.status,
    "cancelled",
  );
});
test("expired leases cannot report success, and stale tasks never auto-requeue", async () => {
  const m = await machine(),
    t = await task(),
    c = (await request("/api/runner/claim", {}, null, m.headers)).data;
  sqlite.prepare("UPDATE tasks SET lease_until=0 WHERE id=?").run(t.id);
  assert.equal(
    (
      await request(
        "/api/runner/finish",
        { task_id: t.id, lease: c.lease, status: "completed" },
        null,
        m.headers,
      )
    ).status,
    409,
  );
  const w = await request("/api/workspace");
  assert.equal(w.data.tasks[0].status, "interrupted");
  assert.equal(
    (await request("/api/runner/claim", {}, null, m.headers)).data.task,
    null,
  );
});
test("incorrect lease and sibling machine are rejected", async () => {
  const m = await machine(),
    other = await machine(),
    t = await task(),
    c = (await request("/api/runner/claim", {}, null, m.headers)).data;
  assert.equal(
    (
      await request(
        "/api/runner/pulse",
        { task_id: t.id, lease: c.lease },
        null,
        other.headers,
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await request(
        "/api/runner/pulse",
        { task_id: t.id, lease: "wrong" },
        null,
        m.headers,
      )
    ).status,
    409,
  );
});
test("cross-origin writes rejected and invalid payload bounded", async () => {
  assert.equal(
    (
      await request(
        "/api/tasks",
        { title: "x" },
        {},
        { origin: "https://evil.example" },
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await request("/api/tasks", {
        title: "x",
        brief: "y".repeat(17000),
        request_key: "long",
      })
    ).status,
    400,
  );
});
test("keys never returned in workspace or export; stored hashed", async () => {
  const m = await machine();
  const w = await request("/api/workspace"),
    exp = await request("/api/export");
  assert.ok(!JSON.stringify(w).includes(m.token));
  assert.ok(!JSON.stringify(exp).includes("token_hash"));
  assert.equal(
    sqlite.prepare("SELECT token_hash FROM machines WHERE id=?").get(m.id)
      .token_hash,
    await hash(m.token),
  );
});
test("drafts do not execute, explicit queue launches them", async () => {
  const m = await machine(),
    t = await task("alice", { draft: true });
  assert.equal(
    (await request("/api/runner/claim", {}, null, m.headers)).data.task,
    null,
  );
  await request(`/api/tasks/${t.id}/queue`, {});
  assert.equal(
    (await request("/api/runner/claim", {}, null, m.headers)).data.task.id,
    t.id,
  );
});
test("MCP status uses caller identity and create is idempotent", async () => {
  const a = {
    id: 1,
    method: "tools/call",
    params: {
      name: "build_desk_create",
      arguments: {
        title: "From Dot",
        brief: "Build a site",
        request_key: "mcp-one",
        draft: true,
      },
    },
  };
  await request("/mcp", a);
  await request("/mcp", a);
  const own = await request("/mcp", {
    id: 2,
    method: "tools/call",
    params: { name: "build_desk_status" },
  });
  const other = await request(
    "/mcp",
    { id: 2, method: "tools/call", params: { name: "build_desk_status" } },
    "bob",
  );
  assert.equal(JSON.parse(own.data.result.content[0].text).tasks.length, 1);
  assert.equal(JSON.parse(other.data.result.content[0].text).tasks.length, 0);
});
test("probe-only runner leaves Codex work queued", async () => {
  const m = await machine();
  await request(
    "/api/runner/heartbeat",
    { capabilities: ["probe"] },
    null,
    m.headers,
  );
  await task("alice", { mode: "codex" });
  assert.equal(
    (await request("/api/runner/claim", {}, null, m.headers)).data.task,
    null,
  );
});
test("non-object JSON is rejected without an internal error", async () => {
  assert.equal((await request("/api/tasks", null)).status, 400);
  assert.equal((await request("/api/machines", [])).status, 400);
});
test("artifact upload requires the active lease and download requires the owner", async () => {
  const m = await machine(),
    t = await task();
  const c = (await request("/api/runner/claim", {}, null, m.headers)).data;
  const upload = (lease) =>
    handle(
      new Request(`https://test.local/api/runner/artifact?task=${t.id}`, {
        method: "POST",
        headers: { ...m.headers, "X-Build-Lease": lease },
        body: new Uint8Array([80, 75, 3, 4, 0, 0]),
      }),
      env,
    );
  assert.equal((await upload("invalid")).status, 409);
  assert.equal((await upload(c.lease)).status, 200);
  const response = await handle(
    new Request(`https://test.local/api/tasks/${t.id}/artifact`, {
      headers: { "oai-authenticated-user-id": "alice" },
    }),
    env,
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Content-Type"), "application/zip");
  assert.equal(
    (await request(`/api/tasks/${t.id}/artifact`, undefined, "bob")).status,
    404,
  );
  await request(`/api/tasks/${t.id}/cancel`, {});
  assert.equal((await upload(c.lease)).status, 409);
});
