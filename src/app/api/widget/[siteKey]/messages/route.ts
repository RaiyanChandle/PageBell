import { NextResponse } from "next/server";
import { z } from "zod";
import { getAppConfig } from "@/server/config/env";
import {
  authorizeVisitorSession,
  authorizeWidgetOrigin,
  getWidgetClientIp,
  handleWidgetPreflight,
  jsonError,
  widgetCorsHeaders,
} from "@/server/widget/auth";
import { acceptVisitorMessage } from "@/server/widget/service";

export const dynamic = "force-dynamic";

const MessageRequestSchema = z
  .object({
    conversationId: z.string().min(1).max(128),
    text: z.string(),
  })
  .strict();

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

    const contentLength = Number(request.headers.get("content-length") ?? "0");
    if (contentLength > 256 * 1024) {
      return jsonError(413, "payload_too_large", "Request body exceeds 256 KiB limit", ctx.originHeader);
    }

    let rawText: string;
    try {
      rawText = await request.text();
    } catch {
      return jsonError(400, "invalid_body", "Could not read request body", ctx.originHeader);
    }
    if (Buffer.byteLength(rawText, "utf8") > 256 * 1024) {
      return jsonError(413, "payload_too_large", "Request body exceeds 256 KiB limit", ctx.originHeader);
    }

    let body: unknown;
    try {
      body = JSON.parse(rawText);
    } catch {
      return jsonError(400, "invalid_json", "Invalid JSON body", ctx.originHeader);
    }

    const parsed = MessageRequestSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(422, "validation_error", "Invalid message payload", ctx.originHeader);
    }

    const trimmed = parsed.data.text.trim();
    const codePoints = [...trimmed].length;
    if (codePoints < 1 || codePoints > 2000) {
      return jsonError(
        422,
        "invalid_message_length",
        "Message must be between 1 and 2000 characters",
        ctx.originHeader
      );
    }

    const config = getAppConfig();
    const result = acceptVisitorMessage(ctx.db, {
      siteId: ctx.site.id,
      sessionId: sess.sessionId,
      conversationId: parsed.data.conversationId,
      text: trimmed,
      actionId,
      appSecret: config.APP_SECRET,
      clientIp: getWidgetClientIp(request),
    });

    if (result.status !== 202) {
      return jsonError(
        result.status,
        result.code,
        result.message,
        ctx.originHeader,
        result.retryAfterSeconds ? { "Retry-After": String(result.retryAfterSeconds) } : undefined
      );
    }

    return NextResponse.json(result.body, {
      status: 202,
      headers: widgetCorsHeaders(ctx.originHeader),
    });
  } finally {
    ctx.db.close();
  }
}
