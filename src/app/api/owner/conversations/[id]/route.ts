import { NextResponse } from "next/server";
import { authorizeOwnerRequest, ownerJsonError } from "@/server/owner/auth";
import { getOwnerConversationDetail } from "@/server/owner/conversations";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = authorizeOwnerRequest(request);
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  try {
    const { id } = await context.params;
    const url = new URL(request.url);
    const beforeSeqParam = url.searchParams.get("beforeSeq");
    const aroundMessageId = url.searchParams.get("aroundMessageId") ?? undefined;
    const beforeSeq = beforeSeqParam ? Number(beforeSeqParam) : undefined;

    const detail = getOwnerConversationDetail(ctx.db, {
      siteId: ctx.siteId,
      conversationId: id,
      beforeSeq: beforeSeq && Number.isInteger(beforeSeq) && beforeSeq > 0 ? beforeSeq : undefined,
      aroundMessageId,
    });

    if (!detail) {
      return ownerJsonError(404, "not_found", "Conversation not found");
    }

    return NextResponse.json(detail, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } finally {
    ctx.db.close();
  }
}
