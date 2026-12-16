import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeOwnerRequest, ownerJsonError } from "@/server/owner/auth";
import { searchConversations } from "@/server/owner/conversations";

export const dynamic = "force-dynamic";

const SearchSchema = z
  .object({
    q: z.string().max(120).optional(),
    state: z.enum(["all", "waiting", "bot", "human", "closed"]).optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    cursor: z.string().max(128).optional(),
  })
  .strict();

export async function POST(request: Request) {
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

    const parsed = SearchSchema.safeParse(body);
    if (!parsed.success) {
      return ownerJsonError(422, "validation_error", "Invalid search parameters");
    }

    const site = ctx.db.prepare("SELECT timezone FROM sites WHERE id = ?").get(ctx.siteId) as {
      timezone: string;
    };

    const result = searchConversations(ctx.db, {
      siteId: ctx.siteId,
      siteTimezone: site.timezone,
      ...parsed.data,
    });

    return NextResponse.json(result, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } finally {
    ctx.db.close();
  }
}
