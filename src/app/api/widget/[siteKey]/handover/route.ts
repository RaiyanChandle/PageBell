import { NextResponse } from "next/server";
import { z } from "zod";
import { getAppConfig } from "@/server/config/env";
import { checkRateLimit } from "@/server/security/rate-limit";
import {
  authorizeVisitorSession,
  authorizeWidgetOrigin,
  handleWidgetPreflight,
  jsonError,
  widgetCorsHeaders,
} from "@/server/widget/auth";
import { requestHumanHandover } from "@/server/widget/handover";

export const dynamic = "force-dynamic";

const HandoverSchema = z.object({ conversationId: z.string().min(1).max(128) }).strict();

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

  const { ctx } = auth;
  try {
    const sess = authorizeVisitorSession(ctx, request);
    if (!sess.ok) return sess.response;

    const actionId = request.headers.get("idempotency-key")?.trim();
    if (!actionId || actionId.length > 128) {
      return jsonError(400, "missing_idempotency_key", "Idempotency-Key header is required", ctx.originHeader);
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonError(400, "invalid_json", "Invalid JSON body", ctx.originHeader);
    }

    const parsed = HandoverSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(422, "validation_error", "Invalid handover payload", ctx.originHeader);
    }

    const config = getAppConfig();
    const limit = checkRateLimit(ctx.db, {
      siteId: ctx.site.id,
      bucket: "widget_handover_sess",
      rawKey: sess.sessionId,
      appSecret: config.APP_SECRET,
      limit: 5,
      windowMs: 60_000,
      actionId,
    });
    if (!limit.allowed) {
      return jsonError(
        429,
        "rate_limited",
        `Please wait ${limit.retryAfterSeconds} seconds before trying again.`,
        ctx.originHeader,
        { "Retry-After": String(limit.retryAfterSeconds) }
      );
    }

    const result = requestHumanHandover(ctx.db, {
      siteId: ctx.site.id,
      sessionId: sess.sessionId,
      conversationId: parsed.data.conversationId,
      actionId,
    });

    if (result.status !== 200) {
      return jsonError(result.status, result.code, result.message, ctx.originHeader);
    }

    return NextResponse.json(result.body, {
      status: 200,
      headers: widgetCorsHeaders(ctx.originHeader),
    });
  } finally {
    ctx.db.close();
  }
}
