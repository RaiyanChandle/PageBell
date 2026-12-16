import { NextResponse } from "next/server";
import { authorizeOwnerRequest, ownerJsonError } from "@/server/owner/auth";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = authorizeOwnerRequest(request);
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  try {
    const { id } = await context.params;
    const article = ctx.db
      .prepare(
        `SELECT id, kind, active_revision_id, version, retired_at, created_at, updated_at
         FROM articles WHERE site_id = ? AND id = ?`
      )
      .get(ctx.siteId, id) as
      | {
          id: string;
          kind: "faq" | "text" | "pdf";
          active_revision_id: string | null;
          version: number;
          retired_at: number | null;
          created_at: number;
          updated_at: number;
        }
      | undefined;

    if (!article) {
      return ownerJsonError(404, "not_found", "Article not found");
    }

    const revisions = ctx.db
      .prepare(
        `SELECT id, number, title, question, body, pages_json, state, warning, error_code, created_at, published_at
         FROM revisions WHERE site_id = ? AND article_id = ?
         ORDER BY number DESC`
      )
      .all(ctx.siteId, id) as Array<{
      id: string;
      number: number;
      title: string;
      question: string | null;
      body: string | null;
      pages_json: string | null;
      state: string;
      warning: string | null;
      error_code: string | null;
      created_at: number;
      published_at: number | null;
    }>;

    return NextResponse.json(
      {
        id: article.id,
        kind: article.kind,
        version: article.version,
        activeRevisionId: article.active_revision_id,
        retiredAt: article.retired_at ? new Date(article.retired_at).toISOString() : null,
        updatedAt: new Date(article.updated_at).toISOString(),
        revisions: revisions.map((r) => ({
          id: r.id,
          number: r.number,
          title: r.title,
          question: r.question,
          body: r.body,
          pages: r.pages_json ? (JSON.parse(r.pages_json) as Array<{ pageNumber: number; text: string }>) : null,
          state: r.state,
          warning: r.warning,
          errorCode: r.error_code,
          createdAt: new Date(r.created_at).toISOString(),
          publishedAt: r.published_at ? new Date(r.published_at).toISOString() : null,
        })),
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } finally {
    ctx.db.close();
  }
}
