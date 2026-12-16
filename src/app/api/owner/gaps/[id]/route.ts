import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeOwnerRequest, ownerJsonError } from "@/server/owner/auth";
import { updateGapState } from "@/server/owner/usage";

export const dynamic = "force-dynamic";

const PatchGapSchema = z
  .object({
    expectedState: z.enum(["open", "resolved"]),
    state: z.enum(["open", "resolved"]),
    resolutionArticleId: z.string().min(1).max(128).nullable().optional(),
  })
  .strict();

export async function PATCH(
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

    const parsed = PatchGapSchema.safeParse(body);
    if (!parsed.success) {
      return ownerJsonError(422, "validation_error", "Invalid gap update payload");
    }

    const { id } = await context.params;
    const res = updateGapState(ctx.db, {
      siteId: ctx.siteId,
      ownerId: ctx.ownerId,
      gapId: id,
      expectedState: parsed.data.expectedState,
      nextState: parsed.data.state,
      resolutionArticleId: parsed.data.resolutionArticleId,
    });

    if (res.status !== 200) {
      return ownerJsonError(res.status, res.code, res.message);
    }

    return NextResponse.json(res.body, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } finally {
    ctx.db.close();
  }
}
