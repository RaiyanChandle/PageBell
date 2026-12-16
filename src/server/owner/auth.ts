import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getAppConfig, type AppConfig } from "@/server/config/env";
import { openDatabase, type SqliteDatabase } from "@/server/db/connection";
import {
  generateId,
  generateOpaqueToken,
  hmacSha256Hex,
  sha256Hex,
  verifyPassword,
} from "@/server/security/crypto";

export const OWNER_COOKIE_NAME = "pagebell_owner_session";
export const IDLE_TIMEOUT_MS = 30 * 60 * 1000;
export const ABSOLUTE_TIMEOUT_MS = 12 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

export interface OwnerSessionContext {
  db: SqliteDatabase;
  config: AppConfig;
  sessionId: string;
  ownerId: string;
  siteId: string;
  email: string;
  csrfToken: string;
}

export function deriveCsrfToken(sessionToken: string, appSecret: string): string {
  return hmacSha256Hex(appSecret, `csrf:${sessionToken}`);
}

export function getClientIpFromRequest(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "127.0.0.1";
}

export function parseCookies(cookieHeader: string | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!cookieHeader) return map;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) map.set(k, decodeURIComponent(v));
  }
  return map;
}

export function buildOwnerCookieHeader(
  token: string,
  appOrigin: string,
  maxAgeSeconds: number
): string {
  const isHttps = appOrigin.startsWith("https://");
  const parts = [
    `${OWNER_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttps) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function ownerJsonError(
  status: number,
  code: string,
  message: string,
  extraHeaders?: Record<string, string>
): NextResponse {
  return NextResponse.json(
    {
      error: {
        code,
        message,
        requestId: `req_${Date.now().toString(36)}`,
      },
    },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        ...extraHeaders,
      },
    }
  );
}

export function validateSameAppOrigin(request: Request, appOrigin: string): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  return origin.trim().toLowerCase() === appOrigin.toLowerCase();
}

export async function loginOwner(
  db: SqliteDatabase,
  config: AppConfig,
  params: { email: string; password: string; clientIp: string }
): Promise<
  | {
      ok: true;
      token: string;
      csrfToken: string;
      owner: { id: string; email: string; siteId: string };
      expiresAt: string;
    }
  | { ok: false; status: 401 | 429; code: string; message: string; retryAfterSeconds?: number }
> {
  const now = Date.now();
  const cutoff = now - LOGIN_WINDOW_MS;
  const emailNorm = params.email.trim().toLowerCase();

  const site = db.prepare("SELECT id FROM sites LIMIT 1").get() as { id: string } | undefined;
  if (!site) {
    return { ok: false, status: 401, code: "invalid_credentials", message: "Invalid email or password." };
  }

  const emailIpHmac = hmacSha256Hex(config.APP_SECRET, `login:${emailNorm}:${params.clientIp}`);
  const ipHmac = hmacSha256Hex(config.APP_SECRET, `login_ip:${params.clientIp}`);

  const emailIpHits = (
    db
      .prepare(
        "SELECT COUNT(*) as c FROM rate_hits WHERE site_id = ? AND bucket = 'login_email_ip' AND key_hmac = ? AND occurred_at > ?"
      )
      .get(site.id, emailIpHmac, cutoff) as { c: number }
  ).c;

  const ipHits = (
    db
      .prepare(
        "SELECT COUNT(*) as c FROM rate_hits WHERE site_id = ? AND bucket = 'login_ip' AND key_hmac = ? AND occurred_at > ?"
      )
      .get(site.id, ipHmac, cutoff) as { c: number }
  ).c;

  if (emailIpHits >= 5 || ipHits >= 20) {
    const oldest = db
      .prepare(
        `SELECT MIN(occurred_at) as m FROM rate_hits
         WHERE site_id = ? AND ((bucket = 'login_email_ip' AND key_hmac = ?) OR (bucket = 'login_ip' AND key_hmac = ?)) AND occurred_at > ?`
      )
      .get(site.id, emailIpHmac, ipHmac, cutoff) as { m: number | null };
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil(((oldest.m ?? now) + LOGIN_WINDOW_MS - now) / 1000)
    );
    return {
      ok: false,
      status: 429,
      code: "rate_limited",
      message: `Too many failed sign-in attempts. Try again in ${retryAfterSeconds} seconds.`,
      retryAfterSeconds,
    };
  }

  const owner = db
    .prepare("SELECT id, site_id, email_normalized, password_hash FROM owners WHERE site_id = ? AND email_normalized = ?")
    .get(site.id, emailNorm) as
    | { id: string; site_id: string; email_normalized: string; password_hash: string }
    | undefined;

  const valid = owner ? await verifyPassword(owner.password_hash, params.password) : false;
  if (!owner || !valid) {
    const failId = generateId("fail");
    db.transaction(() => {
      db.prepare(
        "INSERT INTO rate_hits (site_id, bucket, key_hmac, occurred_at, action_id) VALUES (?, 'login_email_ip', ?, ?, ?)"
      ).run(site.id, emailIpHmac, now, failId);
      db.prepare(
        "INSERT INTO rate_hits (site_id, bucket, key_hmac, occurred_at, action_id) VALUES (?, 'login_ip', ?, ?, ?)"
      ).run(site.id, ipHmac, now, failId);
      // Clean expired login hits
      db.prepare(
        "DELETE FROM rate_hits WHERE bucket IN ('login_email_ip', 'login_ip') AND occurred_at <= ?"
      ).run(cutoff);
    })();

    return {
      ok: false,
      status: 401,
      code: "invalid_credentials",
      message: "Invalid email or password.",
    };
  }

  const token = generateOpaqueToken();
  const tokenHash = sha256Hex(token);
  const csrfToken = deriveCsrfToken(token, config.APP_SECRET);
  const csrfHash = sha256Hex(csrfToken);
  const sessionId = generateId("os");
  const expiresAtMs = now + ABSOLUTE_TIMEOUT_MS;

  db.prepare(
    `INSERT INTO owner_sessions (id, site_id, owner_id, token_hash, csrf_hash, created_at, last_active_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(sessionId, owner.site_id, owner.id, tokenHash, csrfHash, now, now, expiresAtMs);

  return {
    ok: true,
    token,
    csrfToken,
    owner: { id: owner.id, email: owner.email_normalized, siteId: owner.site_id },
    expiresAt: new Date(expiresAtMs).toISOString(),
  };
}

export function authorizeOwnerRequest(
  request: Request,
  options: { requireCsrf?: boolean; requireOrigin?: boolean; isPassiveFeed?: boolean } = {}
): { ok: true; ctx: OwnerSessionContext } | { ok: false; response: NextResponse } {
  const config = getAppConfig();

  if (options.requireOrigin && !validateSameAppOrigin(request, config.APP_ORIGIN)) {
    return {
      ok: false,
      response: ownerJsonError(403, "origin_forbidden", "Invalid request origin"),
    };
  }

  const cookies = parseCookies(request.headers.get("cookie"));
  const token = cookies.get(OWNER_COOKIE_NAME);
  if (!token) {
    return {
      ok: false,
      response: ownerJsonError(401, "unauthorized", "Sign in required"),
    };
  }

  const db = openDatabase(config.DB_PATH);
  const now = Date.now();
  const tokenHash = sha256Hex(token);

  const session = db
    .prepare(
      `SELECT os.id, os.site_id, os.owner_id, os.csrf_hash, os.last_active_at, os.expires_at, os.revoked_at,
              o.email_normalized
       FROM owner_sessions os
       JOIN owners o ON o.site_id = os.site_id AND o.id = os.owner_id
       WHERE os.token_hash = ?`
    )
    .get(tokenHash) as
    | {
        id: string;
        site_id: string;
        owner_id: string;
        csrf_hash: string;
        last_active_at: number;
        expires_at: number;
        revoked_at: number | null;
        email_normalized: string;
      }
    | undefined;

  if (
    !session ||
    session.revoked_at !== null ||
    session.expires_at <= now ||
    now - session.last_active_at > IDLE_TIMEOUT_MS
  ) {
    db.close();
    return {
      ok: false,
      response: ownerJsonError(401, "session_expired", "Session expired. Please sign in again."),
    };
  }

  if (options.requireCsrf) {
    const providedCsrf = request.headers.get("x-csrf-token")?.trim() ?? "";
    const expectedCsrf = deriveCsrfToken(token, config.APP_SECRET);
    const providedHash = Buffer.from(sha256Hex(providedCsrf), "hex");
    const expectedHash = Buffer.from(session.csrf_hash, "hex");
    if (
      providedHash.length !== expectedHash.length ||
      !crypto.timingSafeEqual(providedHash, expectedHash) ||
      !crypto.timingSafeEqual(
        Buffer.from(sha256Hex(expectedCsrf), "hex"),
        expectedHash
      )
    ) {
      db.close();
      return {
        ok: false,
        response: ownerJsonError(403, "csrf_invalid", "Invalid or missing CSRF token"),
      };
    }
  }

  // Passive SSE feeds must NOT renew idle session expiry (R03)
  if (!options.isPassiveFeed) {
    db.prepare("UPDATE owner_sessions SET last_active_at = ? WHERE id = ?").run(now, session.id);
  }

  return {
    ok: true,
    ctx: {
      db,
      config,
      sessionId: session.id,
      ownerId: session.owner_id,
      siteId: session.site_id,
      email: session.email_normalized,
      csrfToken: deriveCsrfToken(token, config.APP_SECRET),
    },
  };
}
