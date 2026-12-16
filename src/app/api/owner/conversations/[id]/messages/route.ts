import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeOwnerRequest, ownerJsonError } from "@/server/owner/auth";
import { sendOwnerMessage } from "@/server/owner/conversations";

export const dynamic = "force-dynamic";

const OwnerMessageSchema = z
  .object({
    text: z.string(),
    expectedControlVersion: z.number().int().positive(),
  })
  .strict();

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = authorizeOwnerRequest(request, { requireOrigin: true, requireCsrf: true });
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  try {
    const actionId = request.headers.get("idempotency-key")?.trim();
    if (!actionId || actionId.length > 128) {
      return ownerJsonError(400, "missing_idempotency_key", "Idempotency-Key header is required");
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return ownerJsonError(400, "invalid_json", "Invalid JSON body");
    }

    const parsed = OwnerMessageSchema.safeParse(body);
    if (!parsed.success) {
      return ownerJsonError(422, "validation_error", "Invalid message payload");
    }

    const trimmed = parsed.data.text.trim();
    const len = [...trimmed].length;
    if (len < 1 || len > 2000) {
      return ownerJsonError(422, "invalid_message_length", "Message must be 1 to 2,000 characters.");
    }

    const { id } = await context.params;
    const result = sendOwnerMessage(ctx.db, {
      siteId: ctx.siteId,
      ownerId: ctx.ownerId,
      conversationId: id,
      text: trimmed,
      expectedControlVersion: parsed.data.expectedControlVersion,
      actionId,
    });

    if (result.status !== 201) {
      return ownerJsonError(result.status, result.code, result.message);
    }

    return NextResponse.json(result.body, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } finally {
    ctx.db.close();
  }
}
