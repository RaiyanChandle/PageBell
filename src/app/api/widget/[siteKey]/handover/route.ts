import { NextResponse } from "next/server";
import { z } from "zod";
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
