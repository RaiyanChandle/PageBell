import { NextResponse } from "next/server";
import { z } from "zod";
import { retireArticle } from "@/server/knowledge/service";
import { authorizeOwnerRequest, ownerJsonError } from "@/server/owner/auth";

export const dynamic = "force-dynamic";

const RetireSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    confirm: z.literal(true),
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
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return ownerJsonError(400, "invalid_json", "Invalid JSON body");
    }

    const parsed = RetireSchema.safeParse(body);
    if (!parsed.success) {
      return ownerJsonError(422, "validation_error", "Confirmation and expectedVersion are required.");
    }

    const { id } = await context.params;
    const res = retireArticle(ctx.db, {
      siteId: ctx.siteId,
      articleId: id,
      expectedVersion: parsed.data.expectedVersion,
    });
    if (!res.ok) return ownerJsonError(res.status, res.code, res.message);

    return NextResponse.json(res, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } finally {
    ctx.db.close();
  }
}
