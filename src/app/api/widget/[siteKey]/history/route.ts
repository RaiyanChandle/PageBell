import { NextResponse } from "next/server";
import { z } from "zod";
import {
  authorizeVisitorSession,
  authorizeWidgetOrigin,
  handleWidgetPreflight,
  jsonError,
  widgetCorsHeaders,
} from "@/server/widget/auth";
import { getConversationHistory } from "@/server/widget/handover";

export const dynamic = "force-dynamic";

const HistorySchema = z
  .object({
    conversationId: z.string().min(1).max(128),
    beforeSeq: z.number().int().positive(),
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

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonError(400, "invalid_json", "Invalid JSON body", ctx.originHeader);
    }

    const parsed = HistorySchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(422, "validation_error", "Invalid history request", ctx.originHeader);
    }

    const history = getConversationHistory(
      ctx.db,
      ctx.site.id,
      sess.sessionId,
      parsed.data.conversationId,
      parsed.data.beforeSeq
    );
    if (!history) {
      return jsonError(404, "not_found", "Conversation not found", ctx.originHeader);
    }

    return NextResponse.json(history, {
      status: 200,
      headers: widgetCorsHeaders(ctx.originHeader),
    });
  } finally {
    ctx.db.close();
  }
}
