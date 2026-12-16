import { NextResponse } from "next/server";
import { z } from "zod";
import { getAppConfig } from "@/server/config/env";
import { openDatabase } from "@/server/db/connection";
import {
  buildOwnerCookieHeader,
  getClientIpFromRequest,
  loginOwner,
  ownerJsonError,
  validateSameAppOrigin,
} from "@/server/owner/auth";

export const dynamic = "force-dynamic";

const LoginSchema = z
  .object({
    email: z.string().trim().email(),
    password: z.string().min(1).max(128),
  })
  .strict();

export async function POST(request: Request) {
  const config = getAppConfig();
  if (!validateSameAppOrigin(request, config.APP_ORIGIN)) {
    return ownerJsonError(403, "origin_forbidden", "Invalid request origin");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return ownerJsonError(400, "invalid_json", "Invalid JSON body");
  }

  const parsed = LoginSchema.safeParse(body);
  if (!parsed.success) {
    return ownerJsonError(422, "validation_error", "Enter a valid email and password.");
  }

  const db = openDatabase(config.DB_PATH);
  try {
    const result = await loginOwner(db, config, {
      email: parsed.data.email,
      password: parsed.data.password,
      clientIp: getClientIpFromRequest(request),
    });

    if (!result.ok) {
      return ownerJsonError(
        result.status,
        result.code,
        result.message,
        result.retryAfterSeconds ? { "Retry-After": String(result.retryAfterSeconds) } : undefined
      );
    }

    const res = NextResponse.json(
      {
        owner: result.owner,
        csrfToken: result.csrfToken,
        expiresAt: result.expiresAt,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
    res.headers.set("Set-Cookie", buildOwnerCookieHeader(result.token, config.APP_ORIGIN, 12 * 60 * 60));
    return res;
  } finally {
    db.close();
  }
}
