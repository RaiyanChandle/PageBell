import { NextResponse } from "next/server";
import { authorizeOwnerRequest, ownerJsonError } from "@/server/owner/auth";
import { getUsageSummary } from "@/server/owner/usage";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = authorizeOwnerRequest(request);
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  try {
    const url = new URL(request.url);
    const from = url.searchParams.get("from") ?? undefined;
    const to = url.searchParams.get("to") ?? undefined;
    const dateRe = /^\d{4}-\d{2}-\d{2}$/;

    if ((from && !dateRe.test(from)) || (to && !dateRe.test(to))) {
      return ownerJsonError(422, "validation_error", "Dates must use YYYY-MM-DD format.");
    }
    if (from && to && from > to) {
      return ownerJsonError(422, "validation_error", "Start date must be on or before end date.");
    }

    const site = ctx.db.prepare("SELECT timezone FROM sites WHERE id = ?").get(ctx.siteId) as {
      timezone: string;
    };

    const summary = getUsageSummary(ctx.db, {
      siteId: ctx.siteId,
      siteTimezone: site.timezone,
      from,
      to,
    });

    return NextResponse.json(summary, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } finally {
    ctx.db.close();
  }
}
