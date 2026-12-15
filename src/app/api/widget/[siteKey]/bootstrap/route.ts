import { NextResponse } from "next/server";
import {
  authorizeWidgetOrigin,
  handleWidgetPreflight,
  widgetCorsHeaders,
} from "@/server/widget/auth";
import { PROCESSING_DISCLOSURE } from "@/server/widget/service";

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

  const { db, site, originHeader } = auth.ctx;
  try {
    return NextResponse.json(
      {
        displayName: site.display_name,
        greeting: site.greeting,
        color: site.color,
        position: site.position,
        settingsVersion: site.settings_version,
        disclosureText: PROCESSING_DISCLOSURE,
      },
      {
        status: 200,
        headers: widgetCorsHeaders(originHeader),
      }
    );
  } finally {
    db.close();
  }
}
