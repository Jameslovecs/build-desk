import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
const base = "http://127.0.0.1:4397";
const mode = process.argv.includes("--codex") ? "codex" : "probe";
async function api(route, body) {
  const r = await fetch(base + "/api/" + route, {
    method: body ? "POST" : "GET",
    headers: {
      Cookie: "__sites_local_auth=1",
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const d = await r.json();
  if (!r.ok) throw Error(JSON.stringify(d));
  return d;
}
const me = await api("me");
assert.equal(me.user.id, "local_seedy");
const machine = await api("machines", { name: `QA ${mode} runner` });
const config = path.resolve(`.sites-runtime/smoke-${mode}.json`);
await fs.writeFile(
  config,
  JSON.stringify({
    url: base,
    token: machine.token,
    workspace: path.resolve(".sites-runtime/smoke-builds"),
    codexEnabled: mode === "codex",
    observe: false,
    timeoutMinutes: 10,
  }),
  { mode: 0o600 },
);
const title = mode === "probe" ? "Runner delivery check" : "Focus timer";
const brief =
  mode === "probe"
    ? "Verify the complete runner delivery pipeline."
    : "Create a self-contained index.html focus timer. Use inline CSS and JavaScript. Provide 25-minute start, pause, reset, and a short break mode. Keep the style simple and readable, with accessible labeled buttons. No external dependencies, images, network calls, or package installation. Create README.md with how to open it. Validate JavaScript syntax with Node by extracting the script. Do not access other projects or use external tools. Do not deploy or publish. Finish after the files and verification are complete.";
const task = await api("tasks", {
  title,
  brief,
  acceptance:
    "The source ZIP contains a working index.html and README. Report the checks actually run.",
  mode,
  target: machine.id,
  request_key: `qa-${mode}-${crypto.randomUUID()}`,
});
console.log(`Created ${mode} task ${task.id}`);
const child = spawn(
  process.execPath,
  [
    "runner/index.mjs",
    "start",
    "--once",
    "--config",
    config,
    "--codex-bin",
    path.resolve(".sites-runtime/codex-cli/node_modules/.bin/codex"),
  ],
  { stdio: ["ignore", "pipe", "pipe"] },
);
child.stdout.on("data", (b) => process.stdout.write(b));
child.stderr.on("data", (b) => process.stderr.write(b));
const code = await new Promise((resolve, reject) => {
  child.on("close", resolve);
  child.on("error", reject);
});
const result = await api(`tasks/${task.id}`);
console.log(
  JSON.stringify(
    {
      exitCode: code,
      id: task.id,
      status: result.task.status,
      hasArtifact: result.task.has_artifact,
      result: result.task.result,
      events: result.events.map((x) => ({ kind: x.kind, message: x.message })),
    },
    null,
    2,
  ),
);
assert.equal(result.task.status, "completed");
assert.equal(result.task.has_artifact, true);
const download = await fetch(base + `/api/tasks/${task.id}/artifact`, {
  headers: { Cookie: "__sites_local_auth=1" },
});
assert.equal(download.status, 200);
await fs.writeFile(
  `.sites-runtime/${mode}-result.zip`,
  Buffer.from(await download.arrayBuffer()),
);
