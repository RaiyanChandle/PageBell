const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function normalizeOrigin(
  raw: string,
  options: { allowLocalHttp?: boolean } = {}
): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === "null" || trimmed.includes("*")) {
    return null;
  }
  if (/[\s,]/.test(trimmed)) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.username || parsed.password) {
    return null;
  }
  if (parsed.pathname !== "/" || parsed.search || parsed.hash) {
    return null;
  }
  if (trimmed.endsWith("/") && trimmed !== `${parsed.origin}/`) {
    return null;
  }

  const isHttps = parsed.protocol === "https:";
  const isLocalHttp =
    Boolean(options.allowLocalHttp) &&
    parsed.protocol === "http:" &&
    LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());

  if (!isHttps && !isLocalHttp) {
    return null;
  }

  return parsed.origin;
}
