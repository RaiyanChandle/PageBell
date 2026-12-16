import { NextResponse } from "next/server";
import { authorizeOwnerRequest, buildOwnerCookieHeader } from "@/server/owner/auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const auth = authorizeOwnerRequest(request, { requireOrigin: true, requireCsrf: true });
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  try {
    ctx.db
      .prepare("UPDATE owner_sessions SET revoked_at = ? WHERE id = ?")
      .run(Date.now(), ctx.sessionId);

    const res = new NextResponse(null, {
      status: 204,
      headers: { "Cache-Control": "no-store" },
    });
    res.headers.set("Set-Cookie", buildOwnerCookieHeader("", ctx.config.APP_ORIGIN, 0));
    return res;
  } finally {
    ctx.db.close();
  }
}
