import { NextResponse } from "next/server";
import { authorizeOwnerRequest } from "@/server/owner/auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = authorizeOwnerRequest(request);
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  try {
    return NextResponse.json(
      {
        owner: {
          id: ctx.ownerId,
          email: ctx.email,
          siteId: ctx.siteId,
        },
        csrfToken: ctx.csrfToken,
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } finally {
    ctx.db.close();
  }
}
