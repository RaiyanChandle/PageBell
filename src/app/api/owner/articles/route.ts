import { NextResponse } from "next/server";
import { z } from "zod";
import { createArticleAndQueueIndex } from "@/server/knowledge/service";
import { authorizeOwnerRequest, ownerJsonError } from "@/server/owner/auth";
import { MAX_PDF_BYTES } from "@/worker/pdf-runner";

export const dynamic = "force-dynamic";

const CreateJsonSchema = z
  .object({
    kind: z.enum(["faq", "text"]),
    title: z.string(),
    question: z.string().optional(),
    body: z.string(),
  })
  .strict();

export async function GET(request: Request) {
  const auth = authorizeOwnerRequest(request);
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  try {
    const url = new URL(request.url);
    const status = url.searchParams.get("status") ?? "all";
    const q = url.searchParams.get("q")?.trim().toLowerCase() ?? "";

    const rows = ctx.db
      .prepare(
        `SELECT a.id, a.kind, a.version, a.retired_at, a.updated_at, a.active_revision_id,
                ar.title as active_title, ar.number as active_number, ar.published_at,
                lr.id as latest_rev_id, lr.number as latest_number, lr.title as latest_title,
                lr.state as latest_state, lr.warning as latest_warning, lr.error_code as latest_error_code
         FROM articles a
         LEFT JOIN revisions ar ON ar.id = a.active_revision_id AND ar.site_id = a.site_id
         LEFT JOIN revisions lr ON lr.article_id = a.id AND lr.site_id = a.site_id
           AND lr.number = (SELECT MAX(number) FROM revisions r2 WHERE r2.article_id = a.id)
         WHERE a.site_id = ?
         ORDER BY a.updated_at DESC, a.id DESC`
      )
      .all(ctx.siteId) as Array<{
      id: string;
      kind: "faq" | "text" | "pdf";
      version: number;
      retired_at: number | null;
      updated_at: number;
      active_revision_id: string | null;
      active_title: string | null;
      active_number: number | null;
      published_at: number | null;
      latest_rev_id: string;
      latest_number: number;
      latest_title: string;
      latest_state: string;
      latest_warning: string | null;
      latest_error_code: string | null;
    }>;

    const filtered = rows.filter((r) => {
      const effectiveTitle = (r.active_title ?? r.latest_title).toLowerCase();
      if (q && !effectiveTitle.includes(q)) return false;
      if (status === "published") return r.retired_at === null && r.active_revision_id !== null;
      if (status === "indexing") return r.latest_state === "indexing";
      if (status === "failed") return r.latest_state === "failed";
      if (status === "retired") return r.retired_at !== null;
      return true;
    });

    return NextResponse.json(
      {
        articles: filtered.map((r) => ({
          id: r.id,
          kind: r.kind,
          version: r.version,
          title: r.active_title ?? r.latest_title,
          status: r.retired_at
            ? "retired"
            : r.latest_state === "indexing"
              ? "indexing"
              : r.active_revision_id
                ? "published"
                : r.latest_state,
          activeRevisionNumber: r.active_number,
          latestRevisionNumber: r.latest_number,
          latestState: r.latest_state,
          warning: r.latest_warning,
          errorCode: r.latest_error_code,
          updatedAt: new Date(r.updated_at).toISOString(),
        })),
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } finally {
    ctx.db.close();
  }
}

export async function POST(request: Request) {
  const auth = authorizeOwnerRequest(request, { requireOrigin: true, requireCsrf: true });
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  try {
    const contentType = request.headers.get("content-type") ?? "";
    if (contentType.includes("multipart/form-data")) {
      const contentLength = Number(request.headers.get("content-length") ?? "0");
      if (contentLength > MAX_PDF_BYTES + 64 * 1024) {
        return ownerJsonError(413, "payload_too_large", "PDF upload exceeds 10 MiB limit.");
      }

      const form = await request.formData();
      const title = String(form.get("title") ?? "");
      const file = form.get("file");
      if (!(file instanceof File)) {
        return ownerJsonError(422, "missing_pdf", "A PDF file is required.");
      }
      if (file.size > MAX_PDF_BYTES) {
        return ownerJsonError(413, "pdf_too_large", "PDF must be 10 MiB or smaller.");
      }
      const bytes = Buffer.from(await file.arrayBuffer());

      const res = createArticleAndQueueIndex(ctx.db, {
        siteId: ctx.siteId,
        kind: "pdf",
        title,
        pdfBytes: bytes,
      });
      if (!res.ok) return ownerJsonError(res.status, res.code, res.message);
      return NextResponse.json(
        { articleId: res.articleId, revisionId: res.revisionId },
        { status: 202, headers: { "Cache-Control": "no-store" } }
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return ownerJsonError(400, "invalid_json", "Invalid JSON body");
    }

    const parsed = CreateJsonSchema.safeParse(body);
    if (!parsed.success) {
      return ownerJsonError(422, "validation_error", "Invalid article payload");
    }

    const res = createArticleAndQueueIndex(ctx.db, {
      siteId: ctx.siteId,
      kind: parsed.data.kind,
      title: parsed.data.title,
      question: parsed.data.question,
      body: parsed.data.body,
    });
    if (!res.ok) return ownerJsonError(res.status, res.code, res.message);

    return NextResponse.json(
      { articleId: res.articleId, revisionId: res.revisionId },
      { status: 202, headers: { "Cache-Control": "no-store" } }
    );
  } finally {
    ctx.db.close();
  }
}
