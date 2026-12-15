# SQLite data contract

[Guide](README.md) · [Tasks](task.md) · [Coverage](coverage.md) · [Progress](progress.md)

Use this logical schema to write numbered migrations. Each table below names its essential columns. Each site-scoped row carries `site_id` even when omitted in the column list. Use composite foreign keys to a unique `(site_id, id)` parent, including across joins. Validate payloads at the service boundary and enforce identity, uniqueness, status enums and lengths again in SQL where practical.

## Conventions

Use opaque random IDs for public resources, generated server-side, and integer UTC milliseconds for timestamps. The event cursor is an auto-incrementing integer. Serialize it as a decimal string on the wire. Use created and updated timestamps on mutable rows, UTC ISO 8601 in HTTP responses and a validated IANA site time zone for display. Hash random credentials with SHA-256. Store password hashes as encoded Argon2id strings. Do not store plaintext bearer tokens, environment keys or Gemini responses.

Open each connection with foreign keys enabled, a 5-second busy timeout and WAL on a local volume. Keep writes short, use bound variables, enforce one migration runner and use transactions for migrations. Run integrity and foreign key checks in the clean install test.

## S01 Sites and access

| Table | Fields and invariants |
| --- | --- |
| `schema_migrations` | Global primary key `version`, checksum, applied_at. Refuse changed applied files or an unsupported newer database. |
| `sites` | id, unique public_key, display_name, greeting, color, position, timezone, settings_version. The sample key is `alder`. |
| `allowed_origins` | id, origin, added_at, revoked_at. Unique active site and normalized origin. Re-adding creates a new row. |
| `owners` | id, email_normalized, password_hash, created_at. One per site, unique normalized email for sign-in. |
| `owner_sessions` | id, owner_id, unique token_hash, csrf_hash, last_active_at, expires_at, revoked_at. A refreshed CSRF secret can be derived from the session token and server key for another tab. |
| `visitor_sessions` | id, origin_id, unique token_hash, created_at, expires_at, revoked_at. One credential can only see its own threads. |
| `rate_hits` | bucket, key_hmac, occurred_at, action_id. Index bucket, key and time for rolling counts and expiry. No raw addresses. |
| `actions` | principal_type, principal_id, action_id, operation, request_digest, resource_id, result_code, safe_result_json, created_at. Unique by site, principal and action_id. Include operation, target and normalized content in the digest. Save a bounded response snapshot with no credentials. |

Lookup session revocation and origin validity at feed reads. Expired sessions can be scrubbed of token hashes while retaining non-secret references for historical threads. Retain action records for at least 48 hours and allow automatic client retries for at most 24 hours. Use permanent unique visitor message IDs within the thread.

## S02 Articles and vectors

| Table | Fields and invariants |
| --- | --- |
| `articles` | id, kind (faq, text, pdf), nullable seed_key, active_revision_id, version, retired_at. Unique site and non-null seed key. Active revision must belong to this article. |
| `revisions` | id, article_id, number, title, question for FAQ, body for text or FAQ answer, pages_json for extracted PDF pages, content_hash, state, warning, error_code, published_at. Unique article and number. States are indexing, published, superseded, failed and retired. |
| `pending_uploads` | revision_id primary key, bytes, size, created_at. Hold bounded PDF input until processing finishes. Delete on success, rejection, retirement or expired abandoned job. |
| `chunks` | id, revision_id, ordinal, page_number or null, text, units_json, token_count, model_fingerprint, vector. Unique revision and ordinal. Store complete answer blocks with local block IDs and their original text. |
| `seed_runs` | seed_version, completed_at. Unique per site and version. Upsert missing stable keys only on unfinished first initialization. |

Use a partial unique index for one indexing and one published revision per article. A null active pointer means no eligible source. Within a transaction verify the revision belongs to the article, supersede its predecessor, publish the complete replacement, switch the pointer and increment the article version. On retirement clear the pointer and cancel pending work. Never read by revision state alone.

Encode vectors as little-endian Float32 BLOBs of exactly 1,536 bytes. Validate shape, finite numbers and near-unit norm before writing. Index chunks on site, fingerprint and revision. Exclude retired articles and stale model fingerprints. Remove obsolete vectors once no longer needed. Citation snapshots do not depend on those vectors. See [R07](rules.md#r07-publishing-and-uploads), [R08](rules.md#r08-retrieval-boundary) and [R11](rules.md#r11-citation-integrity).

## S03 Conversations and search

| Table | Fields and invariants |
| --- | --- |
| `conversations` | id, visitor_session_id, state, waiting_reason, human_requested_at, control_version, active_turn_id, next_seq, last_message_at, closed_at. One non-closed thread per visitor session. States follow [R13](rules.md#r13-conversation-control). |
| `messages` | id, conversation_id, seq, role (visitor, assistant, owner, system), kind (text, answer, unknown, notice), status (partial, complete, interrupted), body, reply_to_id, sender_owner_id, client_action_id, created_at, completed_at. Unique conversation and seq. |
| `citations` | id, message_id, unit_index, article_id, revision_id, revision_number, chunk_id_snapshot, title_snapshot, excerpt_snapshot, page_number. Unique message and unit index. Preserve snapshots even if chunks are pruned. |
| `gaps` | id, conversation_id, unique visitor_message_id, reason, state (open or resolved), created_at, resolved_at, resolved_by, optional resolution_article_id. Reference the original text directly. |
| `events` | id integer primary key autoincrement, conversation_id if relevant, audience (owner, thread, both), type, message_id, control_version, payload_json, created_at. Store safe event data only. |

Set `human_requested_at` once per explicit request while waiting, including confirmation of an automatic wait. Clear it when control changes out of waiting. Set `active_turn_id` to the originating visitor message ID. Make a partial unique index on conversation and reply_to_id for one completed assistant response per question. For an interrupted draft, keep an interruption marker and clear withdrawn text from the visible record. A separate final unknown or service notice can then be inserted if appropriate. Index conversation state and recency, messages by thread and seq, events by thread and id, gaps by state and time. On concurrent input allocate seq and append an event under the same transaction.

Use an FTS5 table keyed to an integer message rowid with triggers for inserts, updates and deletes. Index completed searchable messages only. Parameterize literal search tokens and escape FTS operators. Join hits through site and conversation authorization before exposing excerpts. Include a query plan and consistency check in tests. An empty transcript is omitted from the inbox until it has a message or a human request.

## S04 Work and accounting

| Table | Fields and invariants |
| --- | --- |
| `jobs` | id, kind (index or answer), revision_id or visitor_message_id, expected_control_version, state, attempts, lease_owner, lease_until, next_run_at, error_code. Exactly one subject per job and one job per subject and kind. |
| `model_calls` | id, unique visitor_message_id, model, started_at, ended_at, outcome, input_tokens, cached_tokens, output_tokens, thought_tokens, total_tokens, usage_state, price_snapshot_json, estimated_usd_nanos. Token and cost fields are nullable until known. |
| `worker_status` | worker_id, last_seen_at, model_fingerprint, state, safe_error_code. Single worker heartbeat per installation. |

Index ready jobs by kind and availability and calls by site and start time. Lease for 30 seconds, renew every 5 seconds, heartbeat separately and consider a worker stale after 20 seconds. Limit abandoned claims to three before a visible error. Record a call start before contacting Gemini. A reclaimed answer job with a recorded attempt must follow [crash recovery](architecture.md#failure-handling). Use integer nanodollars and decimal rate arithmetic, then round for display only. See [R16](rules.md#r16-honest-analytics).

## Transaction checklist

1. On input, recheck authorization, deduplicate, compare control version where required, reserve quota, append message or action, enqueue work if applicable and append events. Roll back all on error.
2. On a streamed unit, verify the lease, bot state, active turn, version and revisions. Update one partial message, citation and feed entry together. Complete it only after the final protocol checks.
3. On abstention, invalidate any partial text and create one visible fallback, gap, waiting state and events together. A takeover that won the race precludes that fallback. Accounting can still settle once.
4. On takeover, return or closing, compare the expected version, increment it and clear the active turn. Mark pending work canceled and publish the state change. Never hold the SQLite write lock over a network call.
5. When taking a snapshot, read its authorized rows and high-water event cursor in a single read transaction. Keep event replay for at least 24 hours, maintain a pruning watermark and require a fresh snapshot for older cursors. Store this watermark in a small global `event_meta` singleton with `pruned_through`. Do not prune transcripts with event data.

The [API](api.md) controls what may leave the server. Database records are never serialized wholesale.
