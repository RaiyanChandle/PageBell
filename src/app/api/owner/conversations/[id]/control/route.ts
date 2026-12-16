import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeOwnerRequest, ownerJsonError } from "@/server/owner/auth";
import { controlConversation } from "@/server/owner/conversations";

export const dynamic = "force-dynamic";

const ControlSchema = z
  .object({
    action: z.enum(["take", "return", "close"]),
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

    const parsed = ControlSchema.safeParse(body);
    if (!parsed.success) {
      return ownerJsonError(422, "validation_error", "Invalid control payload");
    }

    const { id } = await context.params;
    const result = controlConversation(ctx.db, {
      siteId: ctx.siteId,
      ownerId: ctx.ownerId,
      conversationId: id,
      action: parsed.data.action,
      expectedControlVersion: parsed.data.expectedControlVersion,
      actionId,
    });

    if (result.status !== 200) {
      return ownerJsonError(result.status, result.code, result.message);
    }

    return NextResponse.json(result.body, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } finally {
    ctx.db.close();
  }
}
