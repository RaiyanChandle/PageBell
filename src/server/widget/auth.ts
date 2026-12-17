import { NextResponse } from "next/server";
import { normalizeOrigin } from "@/core/origins";
import { openDatabase, type SqliteDatabase } from "@/server/db/connection";
import { getAppConfig } from "@/server/config/env";
import { sha256Hex } from "@/server/security/crypto";

export interface AuthorizedOriginContext {
  db: SqliteDatabase;
  site: {
    id: string;
    public_key: string;
    display_name: string;
    greeting: string;
    color: string;
    position: "left" | "right";
    timezone: string;
    settings_version: number;
  };
  originRecord: {
    id: string;
    origin: string;
  };
  originHeader: string;
}

export function widgetCorsHeaders(origin: string): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin,
    Vary: "Origin",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, Idempotency-Key",
    "Cache-Control": "no-store",
  };
}

export function jsonError(
  status: number,
  code: string,
  message: string,
  origin?: string | null,
  extraHeaders?: Record<string, string>
): NextResponse {
  const headers: Record<string, string> = origin
    ? { ...widgetCorsHeaders(origin), ...extraHeaders }
    : { "Cache-Control": "no-store", Vary: "Origin", ...extraHeaders };

  return NextResponse.json(
    {
      error: {
        code,
        message,
        requestId: `req_${Date.now().toString(36)}`,
      },
    },
    { status, headers }
  );
}

export function getWidgetClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "127.0.0.1";
}

export function handleWidgetPreflight(request: Request, siteKey: string): NextResponse {
  const rawOrigin = request.headers.get("origin");
  if (!rawOrigin) {
    return new NextResponse(null, { status: 403, headers: { "Cache-Control": "no-store", Vary: "Origin" } });
  }
  const normalized = normalizeOrigin(rawOrigin, { allowLocalHttp: true });
  if (!normalized) {
    return new NextResponse(null, { status: 403, headers: { "Cache-Control": "no-store", Vary: "Origin" } });
  }

  const config = getAppConfig();
  const db = openDatabase(config.DB_PATH);
  try {
    const row = db
      .prepare(
        `SELECT ao.id
         FROM allowed_origins ao
         JOIN sites s ON s.id = ao.site_id
         WHERE s.public_key = ? AND ao.origin = ? AND ao.revoked_at IS NULL`
      )
      .get(siteKey, normalized) as { id: string } | undefined;

    if (!row) {
      return new NextResponse(null, { status: 403, headers: { "Cache-Control": "no-store", Vary: "Origin" } });
    }

    return new NextResponse(null, {
      status: 204,
      headers: widgetCorsHeaders(normalized),
    });
  } finally {
    db.close();
  }
}

export function authorizeWidgetOrigin(
  request: Request,
  siteKey: string
): { ok: true; ctx: AuthorizedOriginContext } | { ok: false; response: NextResponse } {
  const rawOrigin = request.headers.get("origin");
  if (!rawOrigin) {
    return { ok: false, response: jsonError(403, "origin_forbidden", "Missing Origin header") };
  }
  const normalized = normalizeOrigin(rawOrigin, { allowLocalHttp: true });
  if (!normalized) {
    return { ok: false, response: jsonError(403, "origin_forbidden", "Origin is not allowed") };
  }

  const config = getAppConfig();
  const db = openDatabase(config.DB_PATH);

  const site = db
    .prepare(
      `SELECT id, public_key, display_name, greeting, color, position, timezone, settings_version
       FROM sites WHERE public_key = ?`
    )
    .get(siteKey) as AuthorizedOriginContext["site"] | undefined;

  if (!site) {
    db.close();
    return { ok: false, response: jsonError(403, "origin_forbidden", "Site not found") };
  }

  const originRecord = db
    .prepare(
      `SELECT id, origin FROM allowed_origins
       WHERE site_id = ? AND origin = ? AND revoked_at IS NULL`
    )
    .get(site.id, normalized) as { id: string; origin: string } | undefined;

  if (!originRecord) {
    db.close();
    return { ok: false, response: jsonError(403, "origin_forbidden", "Origin is not allowed") };
  }

  return {
    ok: true,
    ctx: {
      db,
      site,
      originRecord,
      originHeader: normalized,
    },
  };
}

export function authorizeVisitorSession(
  ctx: AuthorizedOriginContext,
  request: Request
):
  | { ok: true; sessionId: string }
  | { ok: false; response: NextResponse } {
  const authHeader = request.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return {
      ok: false,
      response: jsonError(401, "unauthorized", "Missing visitor bearer token", ctx.originHeader),
    };
  }

  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    return {
      ok: false,
      response: jsonError(401, "unauthorized", "Empty visitor bearer token", ctx.originHeader),
    };
  }

  const tokenHash = sha256Hex(token);
  const now = Date.now();
  const session = ctx.db
    .prepare(
      `SELECT id, origin_id, expires_at, revoked_at
       FROM visitor_sessions
       WHERE site_id = ? AND token_hash = ?`
    )
    .get(ctx.site.id, tokenHash) as
    | { id: string; origin_id: string; expires_at: number; revoked_at: number | null }
    | undefined;

  if (!session || session.revoked_at !== null || session.expires_at <= now || session.origin_id !== ctx.originRecord.id) {
    return {
      ok: false,
      response: jsonError(401, "session_invalid", "Visitor session is expired or revoked", ctx.originHeader),
    };
  }

  return { ok: true, sessionId: session.id };
}
