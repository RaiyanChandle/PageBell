import { NextResponse } from "next/server";
import { z } from "zod";
import { replaceArticleAndQueueIndex } from "@/server/knowledge/service";
import { authorizeOwnerRequest, ownerJsonError } from "@/server/owner/auth";
import { MAX_PDF_BYTES } from "@/worker/pdf-runner";

export const dynamic = "force-dynamic";

const ReplaceJsonSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    title: z.string(),
    question: z.string().optional(),
    body: z.string(),
  })
  .strict();

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = authorizeOwnerRequest(request, { requireOrigin: true, requireCsrf: true });
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  try {
    const { id } = await context.params;
    const contentType = request.headers.get("content-type") ?? "";

    if (contentType.includes("multipart/form-data")) {
      const contentLength = Number(request.headers.get("content-length") ?? "0");
      if (contentLength > MAX_PDF_BYTES + 64 * 1024) {
        return ownerJsonError(413, "payload_too_large", "PDF upload exceeds 10 MiB limit.");
      }
      const form = await request.formData();
      const expectedVersion = Number(form.get("expectedVersion"));
      const title = String(form.get("title") ?? "");
      const file = form.get("file");

      if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
        return ownerJsonError(422, "validation_error", "Valid expectedVersion is required.");
      }
      if (!(file instanceof File)) {
        return ownerJsonError(422, "missing_pdf", "A PDF file is required.");
      }
      if (file.size > MAX_PDF_BYTES) {
        return ownerJsonError(413, "pdf_too_large", "PDF must be 10 MiB or smaller.");
      }
      const bytes = Buffer.from(await file.arrayBuffer());

      const res = replaceArticleAndQueueIndex(ctx.db, {
        siteId: ctx.siteId,
        articleId: id,
        expectedVersion,
        title,
        pdfBytes: bytes,
      });
      if (!res.ok) return ownerJsonError(res.status, res.code, res.message);
      return NextResponse.json(
        { articleId: res.articleId, revisionId: res.revisionId, number: res.number },
        { status: 202, headers: { "Cache-Control": "no-store" } }
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return ownerJsonError(400, "invalid_json", "Invalid JSON body");
    }

    const parsed = ReplaceJsonSchema.safeParse(body);
    if (!parsed.success) {
      return ownerJsonError(422, "validation_error", "Invalid replacement payload");
    }

    const res = replaceArticleAndQueueIndex(ctx.db, {
      siteId: ctx.siteId,
      articleId: id,
      expectedVersion: parsed.data.expectedVersion,
      title: parsed.data.title,
      question: parsed.data.question,
      body: parsed.data.body,
    });
    if (!res.ok) return ownerJsonError(res.status, res.code, res.message);

    return NextResponse.json(
      { articleId: res.articleId, revisionId: res.revisionId, number: res.number },
      { status: 202, headers: { "Cache-Control": "no-store" } }
    );
  } finally {
    ctx.db.close();
  }
}
