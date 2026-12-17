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
import { PROCESSING_DISCLOSURE } from "@/server/widget/service";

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

  const { db, site, originHeader } = auth.ctx;
  try {
    const config = getAppConfig();
    const limit = checkRateLimit(db, {
      siteId: site.id,
      bucket: "widget_bootstrap_ip",
      rawKey: getWidgetClientIp(request),
      appSecret: config.APP_SECRET,
      limit: 60,
      windowMs: 60_000,
      actionId: `boot_${Date.now()}`,
    });
    if (!limit.allowed) {
      return jsonError(
        429,
        "rate_limited",
        `Too many requests. Try again in ${limit.retryAfterSeconds} seconds.`,
        originHeader,
        { "Retry-After": String(limit.retryAfterSeconds) }
      );
    }

    return NextResponse.json(
      {
        displayName: site.display_name,
        greeting: site.greeting,
        color: site.color,
        position: site.position,
        settingsVersion: site.settings_version,
        disclosureText: PROCESSING_DISCLOSURE,
      },
      {
        status: 200,
        headers: widgetCorsHeaders(originHeader),
      }
    );
  } finally {
    db.close();
  }
}
