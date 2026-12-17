import { NextResponse } from "next/server";
import { getAppConfig } from "@/server/config/env";
import { checkRateLimit } from "@/server/security/rate-limit";
import {
  authorizeWidgetOrigin,
  getWidgetClientIp,
  handleWidgetPreflight,
  jsonError,
  widgetCorsHeaders,
} from "@/server/widget/auth";
import { createVisitorSession } from "@/server/widget/service";

export const dynamic = "force-dynamic";

export function OPTIONS(
  request: Request,
  context: { params: Promise<{ siteKey: string }> }
) {
  return context.params.then(({ siteKey }) => handleWidgetPreflight(request, siteKey));
}

export async function POST(
  request: Request,
  context: { params: Promise<{ siteKey: string }> }
) {
  const { siteKey } = await context.params;
  const auth = authorizeWidgetOrigin(request, siteKey);
  if (!auth.ok) return auth.response;

  const { db, site, originRecord, originHeader } = auth.ctx;
  try {
    const config = getAppConfig();
    const limit = checkRateLimit(db, {
      siteId: site.id,
      bucket: "widget_session_ip",
      rawKey: getWidgetClientIp(request),
      appSecret: config.APP_SECRET,
      limit: 10,
      windowMs: 60_000,
      actionId: `sess_${Date.now()}`,
    });
    if (!limit.allowed) {
      return jsonError(
        429,
        "rate_limited",
        `Too many new sessions. Try again in ${limit.retryAfterSeconds} seconds.`,
        originHeader,
        { "Retry-After": String(limit.retryAfterSeconds) }
      );
    }

    const created = createVisitorSession(db, site.id, originRecord.id);
    return NextResponse.json(created, {
      status: 201,
      headers: widgetCorsHeaders(originHeader),
    });
  } finally {
    db.close();
  }
}
