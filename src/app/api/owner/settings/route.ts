import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeOwnerRequest, ownerJsonError } from "@/server/owner/auth";
import { getOwnerSettings, updateOwnerSettings } from "@/server/owner/settings";

export const dynamic = "force-dynamic";

const UpdateSettingsSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    displayName: z.string(),
    greeting: z.string(),
    color: z.string(),
    position: z.enum(["left", "right"]),
    timezone: z.string(),
    origins: z.array(z.string()).max(50),
    confirmDisable: z.boolean().optional(),
  })
  .strict();

export async function GET(request: Request) {
  const auth = authorizeOwnerRequest(request);
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  try {
    const settings = getOwnerSettings(ctx.db, ctx.siteId, ctx.config.APP_ORIGIN);
    return NextResponse.json(settings, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } finally {
    ctx.db.close();
  }
}

export async function PUT(request: Request) {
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

    const parsed = UpdateSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return ownerJsonError(422, "validation_error", "Invalid settings payload");
    }

    const res = updateOwnerSettings(ctx.db, ctx.siteId, ctx.config.APP_ORIGIN, parsed.data);
    if (!res.ok) {
      return ownerJsonError(res.status, res.code, res.message);
    }

    return NextResponse.json(res.settings, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } finally {
    ctx.db.close();
  }
}
