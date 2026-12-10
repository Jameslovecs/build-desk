import fs from "node:fs/promises";
import path from "node:path";
const table = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc(buf) {
  let n = 0xffffffff;
  for (const v of buf) n = table[(n ^ v) & 255] ^ (n >>> 8);
  return (n ^ 0xffffffff) >>> 0;
}
const excluded = new Set([
  ".git",
  ".codex",
  ".claude",
  "node_modules",
  ".next",
  ".wrangler",
  ".sites-runtime",
  "coverage",
  ".DS_Store",
]);
export async function restore(buffer, root) {
  let offset = 0,
    count = 0,
    total = 0;
  while (
    offset + 4 <= buffer.length &&
    buffer.readUInt32LE(offset) === 0x04034b50
  ) {
    if (offset + 30 > buffer.length) throw Error("Truncated archive.");
    const method = buffer.readUInt16LE(offset + 8),
      flags = buffer.readUInt16LE(offset + 6),
      size = buffer.readUInt32LE(offset + 18),
      nameLength = buffer.readUInt16LE(offset + 26),
      extra = buffer.readUInt16LE(offset + 28);
    if (method !== 0 || flags & 8)
      throw Error("Only Build Desk source archives are supported.");
    const name = buffer
      .subarray(offset + 30, offset + 30 + nameLength)
      .toString("utf8");
    const segments = name.split("/");
    if (
      !name ||
      name.includes("\\") ||
      name.startsWith("/") ||
      segments.some(
        (s) =>
          s === ".." ||
          s === "." ||
          excluded.has(s) ||
          /^\.env|^\.dev\.vars|\.(pem|key|p12|sqlite|db)$/i.test(s),
      )
    )
      throw Error("Unsafe archive path.");
    const start = offset + 30 + nameLength + extra,
      end = start + size;
    if (
      end > buffer.length ||
      ++count > 300 ||
      (total += size) > 9 * 1024 * 1024
    )
      throw Error("Archive limits exceeded.");
    const file = path.resolve(root, ...segments);
    if (!file.startsWith(path.resolve(root) + path.sep))
      throw Error("Unsafe archive path.");
    await fs.mkdir(path.dirname(file), { recursive: true });
    const data = buffer.subarray(start, end);
    if (crc(data) !== buffer.readUInt32LE(offset + 14))
      throw Error("Archive checksum mismatch.");
    await fs.writeFile(file, data, { flag: "wx" });
    offset = end;
  }
  return count;
}
export async function archive(root) {
  const files = [],
    skipped = [];
  let size = 0;
  async function walk(dir, rel = "") {
    for (const e of await fs.readdir(dir, { withFileTypes: true })) {
      const name = path.posix.join(rel, e.name);
      if (
        excluded.has(e.name) ||
        /^\.env|^\.dev\.vars|\.(pem|key|p12|sqlite|db)$/i.test(e.name) ||
        e.isSymbolicLink()
      ) {
        skipped.push(name);
        continue;
      }
      if (e.isDirectory()) {
        if (name.split("/").length < 12)
          await walk(path.join(dir, e.name), name);
        continue;
      }
      if (!e.isFile()) continue;
      const st = await fs.stat(path.join(dir, e.name));
      if (
        files.length >= 300 ||
        size + st.size > 9 * 1024 * 1024 ||
        st.size > 2 * 1024 * 1024
      ) {
        skipped.push(name);
        continue;
      }
      const data = await fs.readFile(path.join(dir, e.name));
      if (
        /\b(?:sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9_]{20,}|bd_[a-f0-9]{64})\b/.test(
          data.toString("utf8"),
        )
      ) {
        skipped.push(name);
        continue;
      }
      files.push({ name, data });
      size += data.length;
    }
  }
  await walk(root);
  const locals = [],
    central = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name),
      c = crc(f.data),
      h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(0x800, 6);
    h.writeUInt32LE(c, 14);
    h.writeUInt32LE(f.data.length, 18);
    h.writeUInt32LE(f.data.length, 22);
    h.writeUInt16LE(name.length, 26);
    locals.push(h, name, f.data);
    const d = Buffer.alloc(46);
    d.writeUInt32LE(0x02014b50);
    d.writeUInt16LE(20, 4);
    d.writeUInt16LE(20, 6);
    d.writeUInt16LE(0x800, 8);
    d.writeUInt32LE(c, 16);
    d.writeUInt32LE(f.data.length, 20);
    d.writeUInt32LE(f.data.length, 24);
    d.writeUInt16LE(name.length, 28);
    d.writeUInt32LE(offset, 42);
    central.push(d, name);
    offset += h.length + name.length + f.data.length;
  }
  const cd = Buffer.concat(central),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return {
    buffer: Buffer.concat([...locals, cd, end]),
    files: files.length,
    skipped,
  };
}
