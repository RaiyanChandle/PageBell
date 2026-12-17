import type { SqliteDatabase } from "@/server/db/connection";
import type { AppConfig, GeminiConfig } from "@/server/config/env";
import { generateId } from "@/server/security/crypto";
import type { LocalEmbedder } from "@/worker/embeddings";
import {
  GeminiProviderError,
  streamGeminiAnswer,
  type FetchLike,
} from "@/worker/gemini";
import { retrieveEvidenceForQuery, type RetrievedEvidence } from "@/worker/retrieval";

export async function processAnswerJob(
  db: SqliteDatabase,
  jobId: string,
  leaseOwner: string,
  appConfig: AppConfig,
  geminiConfig: GeminiConfig,
  embedder: LocalEmbedder,
  fetchImpl?: FetchLike
): Promise<{
  outcome: "answered" | "abstained_local" | "abstained_model" | "failed" | "canceled";
  topScore: number | null;
  citedTitles: string[];
}> {
  const job = db
    .prepare(
      `SELECT id, site_id, visitor_message_id, expected_control_version, state, lease_owner
       FROM jobs WHERE id = ? AND kind = 'answer'`
    )
    .get(jobId) as
    | {
        id: string;
        site_id: string;
        visitor_message_id: string;
        expected_control_version: number;
        state: string;
        lease_owner: string | null;
      }
    | undefined;

  if (!job || job.state !== "running" || job.lease_owner !== leaseOwner) {
    return { outcome: "canceled", topScore: null, citedTitles: [] };
  }

  const msg = db
    .prepare(`SELECT id, conversation_id, body FROM messages WHERE site_id = ? AND id = ?`)
    .get(job.site_id, job.visitor_message_id) as
    | { id: string; conversation_id: string; body: string }
    | undefined;

  const conv = msg
    ? (db
        .prepare(
          `SELECT id, state, control_version, active_turn_id, next_seq
           FROM conversations WHERE site_id = ? AND id = ?`
        )
        .get(job.site_id, msg.conversation_id) as
        | {
            id: string;
            state: string;
            control_version: number;
            active_turn_id: string | null;
            next_seq: number;
          }
        | undefined)
    : undefined;

  if (
    !msg ||
    !conv ||
    conv.state !== "bot" ||
    conv.active_turn_id !== msg.id ||
    conv.control_version !== job.expected_control_version
  ) {
    db.prepare("UPDATE jobs SET state = 'canceled', updated_at = ? WHERE id = ?").run(
      Date.now(),
      job.id
    );
    return { outcome: "canceled", topScore: null, citedTitles: [] };
  }

  // Local MiniLM query embedding and active-site retrieval (T21, T23)
  const queryVector = await embedder.embed(msg.body);
  const retrieved = retrieveEvidenceForQuery(db, {
    siteId: job.site_id,
    queryVector,
    modelFingerprint: embedder.fingerprint,
    minScore: appConfig.RETRIEVAL_MIN_SCORE,
  });

  const evidenceMap = new Map<string, RetrievedEvidence>();
  for (const ev of retrieved.evidence) {
    evidenceMap.set(ev.id, ev);
  }

  let assistantMsgId: string | null = null;
  let assistantSeq: number | null = null;
  const acceptedUnits: Array<{ unitIndex: number; ev: RetrievedEvidence }> = [];
  const seenUnitIds = new Set<string>();

  const commitUnknownOrFailure = (
    kind: "unknown" | "notice",
    reason: "knowledge_gap" | "service_error",
    bodyText: string,
    callId: string | null,
    callOutcome: "abstained" | "failed" | null,
    usage: {
      inputTokens: number | null;
      cachedTokens: number | null;
      outputTokens: number | null;
      thoughtTokens: number | null;
      totalTokens: number | null;
      usageState: "complete" | "incomplete" | "missing";
      estimatedUsdNanos: number | null;
    } | null,
    errorCode: string | null
  ) => {
    const now = Date.now();
    db.transaction(() => {
      const currentConv = db
        .prepare("SELECT state, control_version, active_turn_id, next_seq FROM conversations WHERE id = ?")
        .get(conv.id) as
        | { state: string; control_version: number; active_turn_id: string | null; next_seq: number }
        | undefined;

      if (
        !currentConv ||
        currentConv.state !== "bot" ||
        currentConv.active_turn_id !== msg.id ||
        currentConv.control_version !== job.expected_control_version
      ) {
        return;
      }

      if (assistantMsgId) {
        db.prepare("UPDATE messages SET status = 'interrupted', body = '' WHERE id = ?").run(
          assistantMsgId
        );
        db.prepare(
          `INSERT INTO events (site_id, conversation_id, audience, type, message_id, control_version, payload_json, created_at)
           VALUES (?, ?, 'both', 'answer.withdrawn', ?, ?, ?, ?)`
        ).run(
          job.site_id,
          conv.id,
          assistantMsgId,
          currentConv.control_version,
          JSON.stringify({ conversationId: conv.id, messageId: assistantMsgId }),
          now
        );
      }

      const finalMsgId = generateId("msg");
      const seq = currentConv.next_seq;
      const newVersion = currentConv.control_version + 1;

      db.prepare(
        `INSERT INTO messages (id, site_id, conversation_id, seq, role, kind, status, body, reply_to_id, created_at, completed_at)
         VALUES (?, ?, ?, ?, 'assistant', ?, 'complete', ?, ?, ?, ?)`
      ).run(finalMsgId, job.site_id, conv.id, seq, kind, bodyText, msg.id, now, now);

      db.prepare(
        `UPDATE conversations
         SET state = 'waiting', waiting_reason = ?, control_version = ?, active_turn_id = NULL, next_seq = ?, last_message_at = ?
         WHERE id = ?`
      ).run(reason, newVersion, seq + 1, now, conv.id);

      db.prepare(
        `INSERT INTO gaps (id, site_id, conversation_id, visitor_message_id, reason, state, created_at)
         VALUES (?, ?, ?, ?, ?, 'open', ?)`
      ).run(generateId("gap"), job.site_id, conv.id, msg.id, reason, now);

      if (callId && callOutcome && usage) {
        db.prepare(
          `UPDATE model_calls
           SET ended_at = ?, outcome = ?, input_tokens = ?, cached_tokens = ?, output_tokens = ?, thought_tokens = ?, total_tokens = ?, usage_state = ?, estimated_usd_nanos = ?
           WHERE id = ?`
        ).run(
          now,
          callOutcome,
          usage.inputTokens,
          usage.cachedTokens,
          usage.outputTokens,
          usage.thoughtTokens,
          usage.totalTokens,
          usage.usageState,
          usage.estimatedUsdNanos,
          callId
        );
      }

      db.prepare("UPDATE jobs SET state = ?, error_code = ?, updated_at = ? WHERE id = ?").run(
        errorCode ? "failed" : "completed",
        errorCode,
        now,
        job.id
      );

      db.prepare(
        `INSERT INTO events (site_id, conversation_id, audience, type, message_id, control_version, payload_json, created_at)
         VALUES (?, ?, 'both', 'answer.final', ?, ?, ?, ?)`
      ).run(
        job.site_id,
        conv.id,
        finalMsgId,
        newVersion,
        JSON.stringify({
          conversationId: conv.id,
          message: {
            id: finalMsgId,
            seq,
            role: "assistant",
            kind,
            status: "complete",
            body: bodyText,
            replyToId: msg.id,
            clientActionId: null,
            createdAt: new Date(now).toISOString(),
            completedAt: new Date(now).toISOString(),
            citations: [],
          },
        }),
        now
      );

      db.prepare(
        `INSERT INTO events (site_id, conversation_id, audience, type, control_version, payload_json, created_at)
         VALUES (?, ?, 'both', 'thread.changed', ?, ?, ?)`
      ).run(
        job.site_id,
        conv.id,
        newVersion,
        JSON.stringify({
          conversationId: conv.id,
          state: "waiting",
          waitingReason: reason,
          humanRequestedAt: null,
          controlVersion: newVersion,
        }),
        now
      );
    })();
  };

  // Local abstention: no qualifying evidence -> no Gemini call, no cost (T24)
  if (retrieved.evidence.length === 0) {
    commitUnknownOrFailure(
      "unknown",
      "knowledge_gap",
      "I don’t know from the information I have. I’ve flagged your question for the team. Would you like a person to reply?",
      null,
      null,
      null,
      null
    );
    return { outcome: "abstained_local", topScore: retrieved.topScore, citedTitles: [] };
  }

  const rates = {
    usdInputPerM: appConfig.USD_INPUT_PER_M,
    usdCachedPerM: appConfig.USD_CACHED_PER_M,
    usdOutputPerM: appConfig.USD_OUTPUT_PER_M,
  };
  const priceSnapshot = JSON.stringify({
    ...rates,
    currency: "USD",
    priceAsOf: appConfig.PRICE_AS_OF,
  });

  const modelCallId = generateId("mc");
  const startedAt = Date.now();

  db.prepare(
    `INSERT INTO model_calls (id, site_id, visitor_message_id, model, started_at, outcome, usage_state, price_snapshot_json)
     VALUES (?, ?, ?, ?, ?, 'started', 'pending', ?)`
  ).run(modelCallId, job.site_id, msg.id, geminiConfig.GEMINI_MODEL, startedAt, priceSnapshot);

  try {
    const result = await streamGeminiAnswer({
      config: geminiConfig,
      rates,
      question: msg.body,
      evidence: retrieved.evidence.map((e) => ({
        id: e.id,
        topic: e.topic,
        text: e.text,
      })),
      fetchImpl,
      onUnit: (unit, unitIndex) => {
        const ev = evidenceMap.get(unit.id);
        if (!ev || unit.text !== ev.text || seenUnitIds.has(unit.id)) {
          throw new GeminiProviderError(
            "protocol_error",
            200,
            "Model unit did not match unique allowed evidence exactly"
          );
        }
        seenUnitIds.add(unit.id);

        const now = Date.now();
        db.transaction(() => {
          const currentJob = db
            .prepare("SELECT lease_owner, state FROM jobs WHERE id = ?")
            .get(job.id) as { lease_owner: string | null; state: string } | undefined;
          const currentConv = db
            .prepare("SELECT state, control_version, active_turn_id, next_seq FROM conversations WHERE id = ?")
            .get(conv.id) as
            | { state: string; control_version: number; active_turn_id: string | null; next_seq: number }
            | undefined;
          const activeRev = db
            .prepare("SELECT active_revision_id FROM articles WHERE id = ? AND retired_at IS NULL")
            .get(ev.articleId) as { active_revision_id: string | null } | undefined;

          if (
            !currentJob ||
            currentJob.state !== "running" ||
            currentJob.lease_owner !== leaseOwner ||
            !currentConv ||
            currentConv.state !== "bot" ||
            currentConv.active_turn_id !== msg.id ||
            currentConv.control_version !== job.expected_control_version ||
            !activeRev ||
            activeRev.active_revision_id !== ev.revisionId
          ) {
            throw new GeminiProviderError("protocol_error", 200, "Stale turn or revision during stream");
          }

          if (!assistantMsgId) {
            assistantMsgId = generateId("msg");
            assistantSeq = currentConv.next_seq;
            db.prepare(
              `INSERT INTO messages (id, site_id, conversation_id, seq, role, kind, status, body, reply_to_id, created_at)
               VALUES (?, ?, ?, ?, 'assistant', 'answer', 'partial', ?, ?, ?)`
            ).run(assistantMsgId, job.site_id, conv.id, assistantSeq, unit.text, msg.id, now);
            db.prepare("UPDATE conversations SET next_seq = ? WHERE id = ?").run(
              assistantSeq + 1,
              conv.id
            );
          } else {
            const existing = db
              .prepare("SELECT body FROM messages WHERE id = ?")
              .get(assistantMsgId) as { body: string };
            db.prepare("UPDATE messages SET body = ? WHERE id = ?").run(
              `${existing.body}\n\n${unit.text}`,
              assistantMsgId
            );
          }

          db.prepare(
            `INSERT INTO citations (id, site_id, message_id, unit_index, article_id, revision_id, revision_number, chunk_id_snapshot, title_snapshot, excerpt_snapshot, page_number)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            generateId("cit"),
            job.site_id,
            assistantMsgId,
            unitIndex,
            ev.articleId,
            ev.revisionId,
            ev.revisionNumber,
            ev.chunkId,
            ev.title,
            ev.text,
            ev.pageNumber
          );

          acceptedUnits.push({ unitIndex, ev });

          db.prepare(
            `INSERT INTO events (site_id, conversation_id, audience, type, message_id, control_version, payload_json, created_at)
             VALUES (?, ?, 'both', 'answer.unit', ?, ?, ?, ?)`
          ).run(
            job.site_id,
            conv.id,
            assistantMsgId,
            currentConv.control_version,
            JSON.stringify({
              conversationId: conv.id,
              messageId: assistantMsgId,
              seq: assistantSeq,
              unitIndex,
              text: unit.text,
              source: {
                title: ev.title,
                revision: ev.revisionNumber,
                page: ev.pageNumber,
                excerpt: ev.text,
              },
            }),
            now
          );
        })();
      },
    });

    if (result.units.length === 0 || !assistantMsgId) {
      commitUnknownOrFailure(
        "unknown",
        "knowledge_gap",
        "I don’t know from the information I have. I’ve flagged your question for the team. Would you like a person to reply?",
        modelCallId,
        "abstained",
        result.usage,
        null
      );
      return { outcome: "abstained_model", topScore: retrieved.topScore, citedTitles: [] };
    }

    const now = Date.now();
    db.transaction(() => {
      const currentConv = db
        .prepare("SELECT state, control_version, active_turn_id FROM conversations WHERE id = ?")
        .get(conv.id) as
        | { state: string; control_version: number; active_turn_id: string | null }
        | undefined;

      if (
        !currentConv ||
        currentConv.state !== "bot" ||
        currentConv.active_turn_id !== msg.id ||
        currentConv.control_version !== job.expected_control_version
      ) {
        return;
      }

      const fullBody = acceptedUnits.map((u) => u.ev.text).join("\n\n");
      db.prepare("UPDATE messages SET status = 'complete', body = ?, completed_at = ? WHERE id = ?").run(
        fullBody,
        now,
        assistantMsgId
      );

      db.prepare("UPDATE conversations SET active_turn_id = NULL, last_message_at = ? WHERE id = ?").run(
        now,
        conv.id
      );

      db.prepare(
        `UPDATE model_calls
         SET ended_at = ?, outcome = 'completed', input_tokens = ?, cached_tokens = ?, output_tokens = ?, thought_tokens = ?, total_tokens = ?, usage_state = ?, estimated_usd_nanos = ?
         WHERE id = ?`
      ).run(
        now,
        result.usage.inputTokens,
        result.usage.cachedTokens,
        result.usage.outputTokens,
        result.usage.thoughtTokens,
        result.usage.totalTokens,
        result.usage.usageState,
        result.usage.estimatedUsdNanos,
        modelCallId
      );

      db.prepare("UPDATE jobs SET state = 'completed', updated_at = ? WHERE id = ?").run(now, job.id);

      db.prepare(
        `INSERT INTO events (site_id, conversation_id, audience, type, message_id, control_version, payload_json, created_at)
         VALUES (?, ?, 'both', 'answer.final', ?, ?, ?, ?)`
      ).run(
        job.site_id,
        conv.id,
        assistantMsgId,
        currentConv.control_version,
        JSON.stringify({
          conversationId: conv.id,
          message: {
            id: assistantMsgId,
            seq: assistantSeq,
            role: "assistant",
            kind: "answer",
            status: "complete",
            body: fullBody,
            replyToId: msg.id,
            clientActionId: null,
            createdAt: new Date(now).toISOString(),
            completedAt: new Date(now).toISOString(),
            citations: acceptedUnits.map((u) => ({
              unitIndex: u.unitIndex,
              title: u.ev.title,
              revision: u.ev.revisionNumber,
              page: u.ev.pageNumber,
              excerpt: u.ev.text,
            })),
          },
        }),
        now
      );
    })();

    return {
      outcome: "answered",
      topScore: retrieved.topScore,
      citedTitles: acceptedUnits.map((u) => u.ev.title),
    };
  } catch (err) {
    const errorCode = err instanceof GeminiProviderError ? err.category : "worker_error";
    commitUnknownOrFailure(
      "notice",
      "service_error",
      "I can’t check the answer right now. I’ve sent your question to the team.",
      modelCallId,
      "failed",
      {
        inputTokens: null,
        cachedTokens: null,
        outputTokens: null,
        thoughtTokens: null,
        totalTokens: null,
        usageState: "missing",
        estimatedUsdNanos: null,
      },
      errorCode
    );
    return { outcome: "failed", topScore: retrieved.topScore, citedTitles: [] };
  }
}
