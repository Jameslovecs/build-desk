export const DEFAULT_PROFILE = {
  name: "Product builder",
  version: 1,
  instructions: `Build a useful, working product with a small, coherent scope. Start with a website when appropriate. Use a simple, natural interface: clear typography, restrained color, no decorative AI slogans. Default to English and support Chinese when requested. Prefer existing dependencies and free services. Never purchase services or enable paid APIs without explicit permission. Implement the core flow, run relevant tests, and check desktop and mobile layouts when browser tooling is available. Deliver source, setup instructions, verification evidence, and an honest list of limitations. Do not publish, push, or change external accounts unless the task explicitly authorizes it. Read and follow the project's AGENTS.md. Keep secrets out of code, logs, artifacts, and commits.`,
};
export const ACTIVE = [
  "preparing",
  "building",
  "verifying",
  "cancel_requested",
];
export const TERMINAL = ["completed", "failed", "cancelled", "interrupted"];
export function clean(value, max = 2000) {
  return String(value ?? "")
    .replace(
      /\b(?:sk-[a-zA-Z0-9_-]{12,}|gh[pousr]_[a-zA-Z0-9_]{16,}|bd_[a-f0-9]{64})\b/g,
      "[redacted]",
    )
    .slice(0, max);
}
export function required(v, name, max = 2000) {
  if (typeof v !== "string" || !v.trim() || v.length > max)
    throw Object.assign(Error(`${name} must be 1–${max} characters.`), {
      status: 400,
    });
  return v.trim();
}
export function safeUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}
export function machineState(m, now = Date.now()) {
  if (m.revoked) return "revoked";
  if (!m.last_seen) return "not_connected";
  if (now - m.last_seen > 90000) return "offline";
  return m.enabled ? "online" : "paused";
}
export function taskInput(b) {
  return {
    title: required(b.title, "Title", 120),
    brief: required(b.brief, "Brief", 16000),
    acceptance: required(
      b.acceptance ||
        "A working result with setup instructions and verification evidence.",
      "Acceptance criteria",
      4000,
    ),
    mode: ["probe", "codex"].includes(b.mode) ? b.mode : "codex",
    target: typeof b.target === "string" && b.target ? b.target : null,
    request_key: required(b.request_key, "Request key", 120),
  };
}
export const now = () => Date.now();
export const id = () => crypto.randomUUID();
export const token = () =>
  `bd_${Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) => x.toString(16).padStart(2, "0")).join("")}`;
export async function hash(s) {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)),
    ),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
}
export function publicTask(t) {
  if (!t) return null;
  const { owner, request_key, lease_hash, lease_until, artifact_key, ...rest } =
    t;
  return {
    ...rest,
    profile: JSON.parse(t.profile),
    has_artifact: !!artifact_key,
  };
}
export function publicMachine(m) {
  const { owner, token_hash, ...rest } = m;
  return {
    ...rest,
    capabilities: JSON.parse(m.capabilities),
    details: JSON.parse(m.details),
    observed: JSON.parse(m.observed).map((s) =>
      Date.now() - (JSON.parse(m.details).observed_at || 0) > 90000
        ? { ...s, status: "unknown" }
        : s,
    ),
    state: machineState(m),
  };
}
