import type { SqliteDatabase } from "@/server/db/connection";
import { generateId, sha256Hex } from "@/server/security/crypto";
import { MAX_PDF_BYTES } from "@/worker/pdf-runner";

export type ArticleKind = "faq" | "text" | "pdf";

export interface CreateArticleInput {
  siteId: string;
  kind: ArticleKind;
  seedKey?: string | null;
  title: string;
  question?: string | null;
  body?: string | null;
  pdfBytes?: Buffer | null;
}

export interface ReplaceArticleInput {
  siteId: string;
  articleId: string;
  expectedVersion: number;
  title: string;
  question?: string | null;
  body?: string | null;
  pdfBytes?: Buffer | null;
}

function countCodePoints(s: string): number {
  return [...s].length;
}

export function validateArticleContent(input: {
  kind: ArticleKind;
  title: string;
  question?: string | null;
  body?: string | null;
  pdfBytes?: Buffer | null;
}): { ok: true; title: string; question: string | null; body: string | null; contentHash: string } | { ok: false; code: string; message: string } {
  const title = input.title.trim();
  const titleLen = countCodePoints(title);
  if (titleLen < 1 || titleLen > 120) {
    return { ok: false, code: "invalid_title", message: "Title must be 1 to 120 characters." };
  }

  if (input.kind === "faq") {
    const question = (input.question ?? "").trim();
    const answer = (input.body ?? "").trim();
    if (countCodePoints(question) < 1 || countCodePoints(question) > 300) {
      return { ok: false, code: "invalid_question", message: "FAQ question must be 1 to 300 characters." };
    }
    if (countCodePoints(answer) < 1 || countCodePoints(answer) > 4000) {
      return { ok: false, code: "invalid_answer", message: "FAQ answer must be 1 to 4,000 characters." };
    }
    return {
      ok: true,
      title,
      question,
      body: answer,
      contentHash: sha256Hex(`faq\n${title}\n${question}\n${answer}`),
    };
  }

  if (input.kind === "text") {
    const body = (input.body ?? "").trim();
    if (countCodePoints(body) < 1 || countCodePoints(body) > 50000) {
      return { ok: false, code: "invalid_body", message: "Article text must be 1 to 50,000 characters." };
    }
    return {
      ok: true,
      title,
      question: null,
      body,
      contentHash: sha256Hex(`text\n${title}\n${body}`),
    };
  }

  // PDF
  const bytes = input.pdfBytes;
  if (!bytes || bytes.byteLength === 0) {
    return { ok: false, code: "missing_pdf", message: "A PDF file is required." };
  }
  if (bytes.byteLength > MAX_PDF_BYTES) {
    return { ok: false, code: "pdf_too_large", message: "PDF must be 10 MiB or smaller." };
  }
  if (bytes.byteLength < 5 || bytes.subarray(0, 5).toString("ascii") !== "%PDF-") {
    return { ok: false, code: "pdf_invalid_header", message: "Uploaded file is not a valid PDF." };
  }

  return {
    ok: true,
    title,
    question: null,
    body: null,
    contentHash: sha256Hex(bytes.toString("base64")),
  };
}

type CreateArticleResult =
  | { ok: true; articleId: string; revisionId: string; jobId: string }
  | { ok: false; status: 409 | 422 | 503; code: string; message: string };

export function createArticleAndQueueIndex(
  db: SqliteDatabase,
  input: CreateArticleInput
): CreateArticleResult {
  const validated = validateArticleContent(input);
  if (!validated.ok) {
    return { ok: false, status: 422, code: validated.code, message: validated.message };
  }

  const now = Date.now();
  const articleId = generateId("art");
  const revisionId = generateId("rev");
  const jobId = generateId("job");

  return db.transaction((): CreateArticleResult => {
    const activeIndexJobs = (
      db
        .prepare(
          "SELECT COUNT(*) as c FROM jobs WHERE site_id = ? AND kind = 'index' AND state IN ('queued', 'running')"
        )
        .get(input.siteId) as { c: number }
    ).c;

    if (activeIndexJobs >= 8) {
      return {
        ok: false,
        status: 503,
        code: "indexing_queue_full",
        message: "Indexing queue is busy. Please try again shortly.",
      };
    }

    db.prepare(
      `INSERT INTO articles (id, site_id, kind, seed_key, active_revision_id, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, NULL, 1, ?, ?)`
    ).run(articleId, input.siteId, input.kind, input.seedKey ?? null, now, now);

    db.prepare(
      `INSERT INTO revisions (id, site_id, article_id, number, title, question, body, content_hash, state, created_at)
       VALUES (?, ?, ?, 1, ?, ?, ?, ?, 'indexing', ?)`
    ).run(
      revisionId,
      input.siteId,
      articleId,
      validated.title,
      validated.question,
      validated.body,
      validated.contentHash,
      now
    );

    if (input.kind === "pdf" && input.pdfBytes) {
      db.prepare(
        `INSERT INTO pending_uploads (revision_id, site_id, bytes, size, created_at)
         VALUES (?, ?, ?, ?, ?)`
      ).run(revisionId, input.siteId, input.pdfBytes, input.pdfBytes.byteLength, now);
    }

    db.prepare(
      `INSERT INTO jobs (id, site_id, kind, revision_id, state, attempts, next_run_at, created_at, updated_at)
       VALUES (?, ?, 'index', ?, 'queued', 0, ?, ?, ?)`
    ).run(jobId, input.siteId, revisionId, now, now, now);

    db.prepare(
      `INSERT INTO events (site_id, audience, type, payload_json, created_at)
       VALUES (?, 'owner', 'article.changed', ?, ?)`
    ).run(input.siteId, JSON.stringify({ articleId, revisionId, state: "indexing" }), now);

    return { ok: true, articleId, revisionId, jobId };
  })();
}

type ReplaceArticleResult =
  | { ok: true; articleId: string; revisionId: string; jobId: string; number: number }
  | { ok: false; status: 404 | 409 | 422 | 503; code: string; message: string };

export function replaceArticleAndQueueIndex(
  db: SqliteDatabase,
  input: ReplaceArticleInput
): ReplaceArticleResult {
  const now = Date.now();

  return db.transaction((): ReplaceArticleResult => {
    const article = db
      .prepare(
        "SELECT id, kind, version, retired_at FROM articles WHERE site_id = ? AND id = ?"
      )
      .get(input.siteId, input.articleId) as
      | { id: string; kind: ArticleKind; version: number; retired_at: number | null }
      | undefined;

    if (!article) {
      return { ok: false, status: 404, code: "not_found", message: "Article not found." };
    }
    if (article.retired_at !== null) {
      return { ok: false, status: 409, code: "article_retired", message: "Retired articles cannot be replaced." };
    }
    if (article.version !== input.expectedVersion) {
      return { ok: false, status: 409, code: "version_conflict", message: "Article was modified in another session." };
    }

    const indexingRev = db
      .prepare("SELECT id FROM revisions WHERE article_id = ? AND state = 'indexing'")
      .get(article.id) as { id: string } | undefined;

    if (indexingRev) {
      return {
        ok: false,
        status: 409,
        code: "indexing_in_progress",
        message: "An update for this article is already indexing.",
      };
    }

    const validated = validateArticleContent({
      kind: article.kind,
      title: input.title,
      question: input.question,
      body: input.body,
      pdfBytes: input.pdfBytes,
    });
    if (!validated.ok) {
      return { ok: false, status: 422, code: validated.code, message: validated.message };
    }

    const activeIndexJobs = (
      db
        .prepare(
          "SELECT COUNT(*) as c FROM jobs WHERE site_id = ? AND kind = 'index' AND state IN ('queued', 'running')"
        )
        .get(input.siteId) as { c: number }
    ).c;

    if (activeIndexJobs >= 8) {
      return {
        ok: false,
        status: 503,
        code: "indexing_queue_full",
        message: "Indexing queue is busy. Please try again shortly.",
      };
    }

    const maxRev = (
      db
        .prepare("SELECT COALESCE(MAX(number), 0) as m FROM revisions WHERE article_id = ?")
        .get(article.id) as { m: number }
    ).m;
    const nextNumber = maxRev + 1;
    const revisionId = generateId("rev");
    const jobId = generateId("job");

    db.prepare(
      `INSERT INTO revisions (id, site_id, article_id, number, title, question, body, content_hash, state, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'indexing', ?)`
    ).run(
      revisionId,
      input.siteId,
      article.id,
      nextNumber,
      validated.title,
      validated.question,
      validated.body,
      validated.contentHash,
      now
    );

    if (article.kind === "pdf" && input.pdfBytes) {
      db.prepare(
        `INSERT INTO pending_uploads (revision_id, site_id, bytes, size, created_at)
         VALUES (?, ?, ?, ?, ?)`
      ).run(revisionId, input.siteId, input.pdfBytes, input.pdfBytes.byteLength, now);
    }

    db.prepare(
      "UPDATE articles SET version = version + 1, updated_at = ? WHERE id = ?"
    ).run(now, article.id);

    db.prepare(
      `INSERT INTO jobs (id, site_id, kind, revision_id, state, attempts, next_run_at, created_at, updated_at)
       VALUES (?, ?, 'index', ?, 'queued', 0, ?, ?, ?)`
    ).run(jobId, input.siteId, revisionId, now, now, now);

    db.prepare(
      `INSERT INTO events (site_id, audience, type, payload_json, created_at)
       VALUES (?, 'owner', 'article.changed', ?, ?)`
    ).run(input.siteId, JSON.stringify({ articleId: article.id, revisionId, state: "indexing" }), now);

    return { ok: true, articleId: article.id, revisionId, jobId, number: nextNumber };
  })();
}

type RetireArticleResult =
  | { ok: true; articleId: string; retiredAt: string }
  | { ok: false; status: 404 | 409; code: string; message: string };

export function retireArticle(
  db: SqliteDatabase,
  params: { siteId: string; articleId: string; expectedVersion: number }
): RetireArticleResult {
  const now = Date.now();

  return db.transaction((): RetireArticleResult => {
    const article = db
      .prepare(
        "SELECT id, version, retired_at FROM articles WHERE site_id = ? AND id = ?"
      )
      .get(params.siteId, params.articleId) as
      | { id: string; version: number; retired_at: number | null }
      | undefined;

    if (!article) {
      return { ok: false, status: 404, code: "not_found", message: "Article not found." };
    }
    if (article.retired_at !== null) {
      return { ok: false, status: 409, code: "already_retired", message: "Article is already retired." };
    }
    if (article.version !== params.expectedVersion) {
      return { ok: false, status: 409, code: "version_conflict", message: "Article was modified in another session." };
    }

    db.prepare(
      "UPDATE articles SET active_revision_id = NULL, retired_at = ?, version = version + 1, updated_at = ? WHERE id = ?"
    ).run(now, now, article.id);

    db.prepare(
      "UPDATE revisions SET state = 'retired' WHERE article_id = ? AND state IN ('published', 'indexing')"
    ).run(article.id);

    db.prepare(
      `UPDATE jobs SET state = 'canceled', updated_at = ?
       WHERE kind = 'index' AND state IN ('queued', 'running')
         AND revision_id IN (SELECT id FROM revisions WHERE article_id = ?)`
    ).run(now, article.id);

    db.prepare(
      `DELETE FROM pending_uploads
       WHERE revision_id IN (SELECT id FROM revisions WHERE article_id = ?)`
    ).run(article.id);

    db.prepare(
      `INSERT INTO events (site_id, audience, type, payload_json, created_at)
       VALUES (?, 'owner', 'article.changed', ?, ?)`
    ).run(params.siteId, JSON.stringify({ articleId: article.id, state: "retired" }), now);

    return { ok: true, articleId: article.id, retiredAt: new Date(now).toISOString() };
  })();
}
