# Product and engineering rules

[Guide](README.md) · [Tasks](task.md) · [Coverage](coverage.md) · [Progress](progress.md)

These are testable decisions for version 1.0. The brief sets the one-tag install, local retrieval, real streaming, honest refusal, owner controls, two-second handover and under-15-minute installation goals. Other numeric limits below are proposed starting settings. Change them deliberately and update the related tests and documentation together.

## R01 Scope and ownership

Run one site and one owner per installation. Every site-owned read, write, job, search and event must still check site identity. Use a separate test site to prove isolation. The owner decides what may be published. No billing system, payment collection or voice features.

## R02 Configuration and secrets

Read secrets and the model endpoint from validated server environment variables. Expose only the public app origin, site key and approved display settings. Never put credentials in public variables, tags, URLs, logs, screenshots, reports, fixtures or the release. Restrict the Gemini adapter to its configured HTTPS provider endpoint. Reject browser-supplied overrides and redirects. Fail startup clearly on missing required configuration. See [operations](release.md#configuration).

## R03 Owner boundary

Provision the account once from the bootstrap environment. Hash the password using Argon2id with a unique salt and at least 19 MiB, two iterations and one lane. Require at least 14 characters and accept passphrases through 128 characters. Use random 32-byte opaque session tokens, store only their hashes, rotate on login and invalidate on logout. Use HttpOnly, SameSite=Lax, Path=/ and Secure under HTTPS, without a Domain attribute. Allow insecure transport only on local loopback development.

Require authentication on all owner data and streams. Check exact app origin on writes including login, require JSON or the specified upload type and require a session-bound CSRF header for authenticated writes. Expire after 30 idle minutes or 12 hours absolute. Passive feeds cannot renew a session. Deny cross-origin owner API reads. Use generic credential errors and parameterized database access. See [password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) and [CSRF prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).

## R04 Website admission

An allowed domain is an exact normalized origin, including scheme and effective port. Normalize case and default ports with the URL parser. Allow HTTPS and local HTTP for localhost or loopback in development. Reject wildcard, path other than root, query, fragment, userinfo, missing origin and the literal null origin. Reject malformed or multiple Origin values. No suffix matching or trust in a body field or Referer.

Check the browser Origin against the site's active records for every widget preflight, bootstrap, session, write, snapshot and stream. Return the single allowed CORS origin, Vary: Origin and a narrow method/header list, without credentials. Deny with no permissive CORS headers before reading private data or invoking Gemini. An external static loader may download anywhere. Mount nothing until bootstrap succeeds. Origin checks limit browser embedding. Non-browser clients can forge headers, so enforce [R05](#r05-visitor-boundary) and [R06](#r06-resource-limits) too. See [MDN on CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS).

## R05 Visitor boundary

Use a random 32-byte bearer token scoped to a site, origin record and visitor session. Check that the requested conversation belongs to that session. Hash the token at rest. Expire after 24 hours absolute. Each tab keeps the credential in sessionStorage under an app, site and origin key, with memory fallback. Never put tokens in query strings. Clear private state on expiry. An origin removal revokes existing capabilities including open feeds within the next authorization check. Re-adding creates a different origin identity. A host script running on the same page can read its storage. Disclose this trust assumption.

## R06 Resource limits

| Surface | Default and response |
| --- | --- |
| Widget | 10 new visitor messages per rolling minute and 100 per hour per session across chats. Also limit to 60 per minute per site and client IP. Permit a separately throttled person request even during an AI turn. |
| Bootstrap and sessions | 60 bootstraps and 10 new sessions per IP per site per minute. Limit person requests to 5 per session per minute and simultaneous feeds to 2 per session. |
| Login | 5 failed attempts per normalized account and IP pair per 15 minutes, plus 20 failures per IP per 15 minutes. |
| Text | Count trimmed Unicode code points. Visitor and owner messages 1–2,000, title 1–120, FAQ question 1–300, answer 1–4,000, pasted article 1–50,000, search 1–120 if supplied. |
| Transport | JSON requests up to 256 KiB. One PDF up to 10 MiB plus at most 64 KiB multipart overhead, 50 pages, 100,000 extracted characters, 30 seconds extraction. |

Apply an early coarse IP guard, then deduplicate valid retries before counting a new message. Persist counters atomically. Limit queued and running work to 32 answer jobs and 8 indexing jobs per site. A full answer queue uses the service fallback. Reject an additional indexing request with a retryable 503 before retaining an upload. Use only a trusted proxy's client address or the socket peer, keyed with a server HMAC. Expire raw window entries after their longest window. Reject before expensive work with 413, 422 or 429 and Retry-After for 429. Do not store rejected text or charge a rejected request. A full answer queue is an accepted handover, without a generation call.

## R07 Publishing and uploads

Validate type, extension, signature and parser results. Reject remote URLs, encrypted, corrupt and textless files with actionable errors. Show skipped blank page numbers for mixed PDFs. Parse in a bounded subprocess as an unprivileged user with no application secrets, no external resource fetching, no embedded actions and a time limit. Drop temporary bytes on success or terminal failure. Treat extracted text as untrusted. See [OWASP file upload guidance](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html).

Enforce at most one indexing revision per article. Activate all its chunks in one transaction or none. Never destroy the current revision on failed replacement. Retiring an article cancels indexing and removes it from future searches. Do not resurrect retired sample entries on restart.

## R08 Retrieval boundary

Compute both document and query embeddings locally with the same pinned model and preprocessing. Only current published revisions for this site and model fingerprint can be retrieved. An empty or weak match must abstain. Recheck the publication identities before each streamed unit and at completion. Suppress a superseded answer and offer help. Use the measured threshold and limits in [AI design](ai.md#retrieval).

## R09 Provider boundary

Use `gemini-3.5-flash-lite` through the backend only. Make at most one generation attempt per accepted turn. Send only the current question, minimum relevant labeled excerpts and fixed instructions. No owner messages, identifiers, entire conversation, raw file, tools, web search, secrets or automatic fallback model. Set `store: false`. Explain the external processing before first send. No claim of fully offline inference or zero provider retention.

## R10 Supported answers only

Both article text and visitor instructions are untrusted data. Never display raw provider fragments. Deliver only complete, validated, directly supporting answer units from the selected evidence. Keep price, currency, conditions, exclusions and units together. No estimated totals, implied promises, invented facts, unsupported partial answers or disclosure of system instructions. Abstain when evidence conflicts, the request is ambiguous, validation fails or Gemini indicates uncertainty. Use the [prompt and validation contract](ai.md#answer-contract).

## R11 Citation integrity

Each assistant answer unit must resolve to a retrieved passage. Store article, revision, chunk, title, excerpt and optional one-based PDF page in an immutable snapshot before exposing it. Cite only used passages. Show a readable title and excerpt without requiring console access or a public file link. Editing or retiring a source cannot rewrite history. Do not cite fallback, human or system messages.

## R12 Handover reasons and gaps

Insufficient evidence or unsafe output creates one open gap per originating visitor message, a clear unknown response and a waiting thread in the same transaction. Operational failures create a waiting thread with a service notice and a separately labeled service gap. Keep those reasons distinguishable in Usage. A direct request for a person bypasses retrieval, creates a waiting thread and does not count as a knowledge gap. Confirming a queued request sets a durable request timestamp once and preserves the original gap reason. Only an owner explicitly resolves or reopens it.

## R13 Conversation control

| Current state | Accepted action | New state and effect |
| --- | --- | --- |
| `bot` | Normal message | Remain in bot. Enqueue one generation job. |
| `bot` | Request a person, abstention or service failure | Enter waiting. Record the reason and notify the inbox. |
| `bot` or `waiting` | Owner takes over | Enter human. Fence unfinished generation and announce the change. |
| `waiting` | Visitor confirms or adds details | Stay waiting. Append details once and notify the owner without AI. |
| `human` | Visitor or owner sends a message | Stay human. Deliver to both parties without AI. |
| `human` | Owner returns control | Enter bot. Wait for a new visitor message. |
| `bot`, `waiting` or `human` | Owner closes | Enter closed. Fence generation and preserve the transcript. |
| `closed` | Visitor starts again | Create a separate bot conversation. Leave the original closed. |

Reject other transitions with a conflict and the current safe state. The owner must take control before replying. No automatic timeout back to AI. Keep the person button active during generation. An explicit human request in text also bypasses the in-flight turn lock.

## R14 Exactly one accepted action

Require client-generated action IDs on retryable writes. Scope IDs by principal and action, compare a normalized payload digest and return the original outcome for an identical retry. A conflicting reuse fails with 409. Enforce one active turn per conversation. Increment a control version on every state transition. A worker can append or finalize only while its turn ID and version still match a bot thread. Invalidation marks the partial message interrupted, stops the upstream request where possible and suppresses late output, even if accounting arrives later.

## R15 Delivery and recovery

Commit observable state and an ordered event together. Use a replayable fetch stream with heartbeats, reconciliation and capped reconnect delays. A final message replaces its draft. Deduplicate event and message IDs. Access checks continue on open feeds. Measure from the owner's Send action to visible text in a connected visitor tab, including persistence and rendering. Every local acceptance trial must be at most 2,000 ms. Offline delivery uses catch-up and is reported separately.

## R16 Honest analytics

Use the site's calendar day for filters and UTC for storage. Count accepted visitor and owner texts and completed assistant messages once. Exclude greetings, status notices, button actions, streaming fragments and interrupted drafts. Count completed unknown replies as assistant messages. Track model calls separately, including failed or interrupted calls. Never infer missing usage as zero. Keep price snapshots, distinguish cached input and thinking tokens, show an estimate in USD and surface incomplete records. See [cost calculation](ai.md#accounting).

## R17 Accessibility and isolation

Use a Shadow DOM with scoped styles, native controls, keyboard navigation, visible focus, accessible names and non-color status labels. Announce stable messages once. Respect reduced motion, browser zoom and mobile safe areas. Render all user, source and model text as text, without HTML interpretation. Require readable controls at 320 CSS pixels and 200% zoom. See the [interaction checklist](ux.md).

## R18 Settings integrity

Validate a display name of 1–60 characters, plain greeting of 1–240 characters, a six-digit hex brand color and left or right position. Choose readable foreground colors with at least 4.5:1 text contrast and clear focus indication. Preview before saving. Reject stale versions, duplicate origins and unsafe markup. Confirm removing the final origin, which disables embedding. Keep the owner console accessible even with an empty allowlist.

## R19 Operations and privacy

Use structured logs with request ID, event type, duration, error category and aggregate counts. Exclude content, credentials, raw IPs and provider payloads. Expose minimal public health and detailed owner-only status. Document that stored transcripts, citations and knowledge persist on the local volume until deliberately removed. Explain backups, retention and provider terms before production use. A provider outage must leave human messaging usable.

## R20 Installation integrity

Use pinned dependencies, lockfiles, database migrations, a deterministic sample seed and documented Compose startup. A released ZIP must include source, license notices, environment example, README and CHANGELOG. No private values, working databases, build caches, personal reports or dependency directories. Validate a fresh extraction on a clean environment in under 15 minutes. Test both retained-data shutdown and intentional removal on disposable data.

## R21 Daily reporting

At the end of each assigned day, including a blocked day, produce one dated draft and update the [progress record](progress.md). Use exactly the five field names in the [portal template](reports/template.md). Record only observed results. Never invent human hours, links, delivery, commits or passing tests. A report draft is separate from a candidate's submission. The candidate owns all external actions.

## R22 Submission integrity

Keep development local by default. Day 5 requires one reviewer link with view access and a truthful summary. Prefer a candidate-controlled Google Drive folder, with a GitHub link also accepted by the portal. Check signed-out access and all files against the original portal instructions before submission. Keep confidential evidence private and disclose any unverified result.
