import { NextResponse } from "next/server";
import {
  authorizeWidgetOrigin,
  handleWidgetPreflight,
  widgetCorsHeaders,
} from "@/server/widget/auth";
import { createVisitorSession } from "@/server/widget/service";

export const dynamic = "force-dynamic";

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

  const { db, site, originRecord, originHeader } = auth.ctx;
  try {
    const created = createVisitorSession(db, site.id, originRecord.id);
    return NextResponse.json(created, {
      status: 201,
      headers: widgetCorsHeaders(originHeader),
    });
  } finally {
    db.close();
  }
}
