import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { archive, restore } from "../runner/archive.mjs";
import { machineState, taskInput, clean } from "../lib/core.mjs";
test("archive excludes secrets, dependencies and symlinks", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "build-desk-test-"));
  try {
    await fs.writeFile(path.join(dir, "index.html"), "<h1>Works</h1>");
    await fs.writeFile(path.join(dir, ".env"), "secret");
    await fs.mkdir(path.join(dir, "node_modules"));
    await fs.writeFile(
      path.join(dir, "node_modules", "dependency.js"),
      "dependency",
    );
    await fs.symlink("/etc/hosts", path.join(dir, "escape"));
    const a = await archive(dir);
    assert.equal(a.files, 1);
    assert.ok(a.skipped.includes(".env"));
    assert.ok(a.skipped.includes("escape"));
    assert.equal(a.buffer.readUInt32LE(0), 0x04034b50);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
test("machine states distinguish never-connected, offline and revoked", () => {
  assert.equal(machineState({}), "not_connected");
  assert.equal(machineState({ last_seen: 1, enabled: 1 }, 100000), "offline");
  assert.equal(
    machineState({ last_seen: 100000, enabled: 0 }, 100001),
    "paused",
  );
  assert.equal(machineState({ revoked: 1 }), "revoked");
});
test("brief validation and known token redaction", () => {
  assert.throws(() => taskInput({ title: "", brief: "x" }));
  assert.equal(clean("bd_" + "a".repeat(64)), "[redacted]");
});
test("source archive roundtrips and rejects traversal", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "build-desk-roundtrip-"));
  try {
    const src = path.join(dir, "src"),
      dst = path.join(dir, "dst");
    await fs.mkdir(src);
    await fs.mkdir(dst);
    await fs.writeFile(path.join(src, "hello.txt"), "hello");
    const a = await archive(src);
    assert.equal(await restore(a.buffer, dst), 1);
    assert.equal(
      await fs.readFile(path.join(dst, "hello.txt"), "utf8"),
      "hello",
    );
    const bad = Buffer.from(a.buffer);
    bad.write("../ab.txt", 30);
    await assert.rejects(() => restore(bad, path.join(dir, "bad")), /Unsafe/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
