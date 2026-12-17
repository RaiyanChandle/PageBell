const REDACTED_KEYS = new Set([
  "password",
  "token",
  "secret",
  "key",
  "apikey",
  "authorization",
  "cookie",
  "csrf",
  "body",
  "text",
  "message",
  "ip",
  "email",
  "prompt",
  "payload",
]);

export function redactLogFields(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    const lower = k.toLowerCase();
    if ([...REDACTED_KEYS].some((rk) => lower.includes(rk))) {
      out[k] = "[REDACTED]";
    } else if (v && typeof v === "object" && !Array.isArray(v)) {
      out[k] = redactLogFields(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function logStructured(
  level: "info" | "warn" | "error",
  event: string,
  fields: Record<string, unknown> = {}
): void {
  const entry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...redactLogFields(fields),
  };
  const line = JSON.stringify(entry);
  if (level === "error") {
    console.error(line);
  } else {
    console.log(line);
  }
}
