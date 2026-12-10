// Redaction helper from Jameslovecs/agent-watch.
export function redact(value, secrets = []) {
  let text = typeof value === "string" ? value : JSON.stringify(value);
  for (const s of secrets.filter((s) => s && s.length > 3))
    text = text.split(s).join("[REDACTED]");
  return text
    .replace(
      /\b(?:sk-[A-Za-z0-9_-]{10,}|gh[pousr]_[A-Za-z0-9_]{15,})\b/g,
      "[REDACTED]",
    )
    .replace(
      /((?:api[_-]?key|authorization|password|token)\s*["']?\s*[:=]\s*["']?)([^\s,"'}]+)/gi,
      "$1[REDACTED]",
    );
}
