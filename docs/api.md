# HTTP and live event contract

[Guide](README.md) · [Tasks](task.md) · [Coverage](coverage.md) · [Progress](progress.md)

Serve the product from the configured public app origin. JSON uses camelCase. Return `Cache-Control: no-store` for private and widget API data. Validate unknown fields, sizes, UTF-8 and credentials before domain work. Return only the fields needed by the caller. Omit search text from URLs, browser history and request logs. See [data contracts](schema.md) and [access rules](rules.md).

## Embed

For the local sample, the complete installation on the host page is one line.

```html
<script defer src="http://localhost:3000/widget.js" data-site="alder"></script>
```

Capture `document.currentScript` during loader execution, derive the API origin from its src and validate the public key. Scope duplicate prevention by app origin and site. The production tag uses the configured public HTTPS origin. Document CSP allowances for the app origin in script-src and connect-src. Support a host-provided script nonce for shadow styles where needed. No inline initialization or owner cookie required.

## Widget API

The prefix is `/api/widget/{siteKey}`. Use fetch with credentials omitted. Browser POSTs send Origin for the authorization check, including snapshot and subscription requests. Support the exact preflight methods and headers (Content-Type, Authorization, Idempotency-Key). Enforce [R04](rules.md#r04-website-admission) on every path. After creating a session, send `Authorization: Bearer <opaque-token>`. Never accept a visitor identity from the body.

| Method and suffix | Input | Success contract |
| --- | --- | --- |
| POST `/bootstrap` | Empty object, public. | 200 with displayName, greeting, color, position, settingsVersion and disclosure text. Forbidden origin gets no configuration. |
| POST `/sessions` | Empty object, public, throttled. | 201 with token, expiresAt, conversationId and initial state. Open the session on first chat open. Persist the returned credential immediately. |
| POST `/snapshot` | conversationId. | 200 with thread state, controlVersion, humanRequestedAt, latest messages, older-page cursor and event cursor. Return only this session’s data. |
| POST `/history` | conversationId, beforeSeq. | 200 with up to 50 older messages and the next cursor. |
| POST `/messages` | conversationId, text and action key. | 202 with messageId, clientActionId, seq and resulting state. Human requests typed in chat bypass the normal bot queue. |
| POST `/handover` | conversationId and action key. | 200 with state, reason, humanRequestedAt and controlVersion. Confirm an existing wait without duplicating a ticket. |
| POST `/events` | conversationId, after cursor. | 200 text/event-stream for one authorized thread. |
| POST `/restart` | closed conversationId and action key. | 201 with a fresh conversationId and bot state, under the same session and quota. |

Create a session without automatic replay on an ambiguous failure. An unclaimed empty session must not appear in the inbox. Starting another session never recovers someone else's thread. Use a random UUID in `Idempotency-Key` for every action key. Match retries by the same key and content, returning the recorded result with no repeated effect. Revalidate current access first. If the recorded control version is stale, take a fresh snapshot before rendering controls. See [R14](rules.md#r14-exactly-one-accepted-action).

## Owner API

All routes are under `/api/owner`. Authentication uses a first-party cookie. Validate the app origin on writes. Include `X-CSRF-Token` on authenticated writes. Require an idempotency key on domain mutations, including file replacement and gap changes. Login and logout use session lifecycle rules. The read-only search POSTs require a valid session, same-origin validation and a CSRF header but no action key. The site comes from the authenticated owner.

| Method and suffix | Request and effect |
| --- | --- |
| POST `/login` | email, password. Set the cookie and return identity plus CSRF token. |
| GET `/session`, POST `/logout` | Read current identity and CSRF token, or invalidate the session and clear the cookie with 204. |
| POST `/conversations/search` | Filter with JSON fields q, state, from, to and cursor. Return conversation summaries, matching message IDs, queue counts, next cursor and snapshot event cursor. |
| GET `/conversations/{id}` | Return state, version, ordered messages, citations, gap links and event cursor. Accept beforeSeq for pagination or aroundMessageId for a search jump. |
| POST `/conversations/{id}/control` | action is take, return or close. Require expectedControlVersion. Return new state and version. |
| POST `/conversations/{id}/messages` | text and expectedControlVersion. Require human state. Return 201 with the committed owner message. |
| GET `/events?after=...` | Site-scoped SSE for inbox, transcript, indexing, settings and gap changes. Use compact invalidations for inactive threads and refetch authorized data. |
| GET `/articles`, GET `/articles/{id}` | List by status or text. Read title, content, type, active revision, pending status, extracted pages, warnings and failures. |
| POST `/articles`, POST `/articles/{id}/revisions` | Accept JSON for FAQ or text, multipart for a PDF. Require title and kind, question and answer for FAQ, body for text or file for PDF. Require expectedVersion on replacement. Return 202 with articleId and revisionId. |
| POST `/articles/{id}/retire` | Require expectedVersion and confirmation. Remove from retrieval and return status. A failed upload can be retried through a new revision. |
| GET `/settings`, PUT `/settings` | Read public values, allowed origins, time zone and computed tag. Validate the complete edit with expectedVersion and confirmDisable when removing the final origin. Return canonical values and version. |
| GET `/usage` | Use from and to calendar dates. Return sender counts, token breakdown, estimated USD, known and incomplete calls, knowledge and service gap totals. |
| POST `/gaps/search`, PATCH `/gaps/{id}` | Filter by state, reason, q, dates and cursor. Change open or resolved with expectedState and optional resolutionArticleId. Return the updated record. |
| GET `/status` | Show readiness, migration version, index state, safe provider error category and last successful check time. |

Use inclusive local date inputs, converted to a half-open UTC interval ending at the following local midnight. Default to the last seven calendar days including today. Limit list pages to 50 with stable ID tie-breakers. Preserve a reading position when a live update changes sort order. Escape displayed search matches.

## Streaming

Use an authenticated fetch reader on both surfaces. Send SSE frames with a decimal id, named event and JSON data, terminated by a blank line. Use a streaming UTF-8 decoder and a real SSE parser. An example single frame follows.

```text
id: 291
event: answer.unit
data: {"conversationId":"c7","messageId":"m9","seq":2,"unitIndex":0,"text":"A flat repair costs $18 per wheel, including a standard inner tube and labor.","source":{"title":"Service prices","revision":1,"page":null,"excerpt":"A flat repair costs $18 per wheel, including a standard inner tube and labor."}}

```

| Event | How the client applies it |
| --- | --- |
| `message.saved` | Reconcile a visitor, owner or notice message by id or clientActionId. Never append an optimistic duplicate. |
| `answer.unit` | Append one verified unit and citation once per message and unitIndex. |
| `answer.final` | Replace the draft with the complete message, authoritative text and citations. Also used for a completed unknown. |
| `answer.withdrawn` | Clear the interrupted draft and its displayed sources. No more units for it are eligible. |
| `thread.changed` | Apply state, humanRequestedAt and controlVersion, update labels, actions and queue order. |
| `article.changed`, `gap.changed`, `settings.changed` | Invalidate the relevant owner view. Widget updates can wait for the next approved bootstrap. |
| `access.revoked`, `sync.required` | End the feed. Clear unauthorized data or obtain a new authorized snapshot respectively. |

Only send events permitted to that audience. Owner-only payloads cannot ride on a visitor feed. Recheck authority at every polling cycle. On expiry or origin removal, send a content-free termination if possible, stop the stream and fail subsequent requests. On boot, use a consistent snapshot cursor. Reconnect after the last applied event at approximately 0.5, 1, 2, 4 and then 8 seconds with jitter. Ignore duplicates. Global cursor gaps can belong to other threads. If the cursor predates retained events return 410 and fetch a new snapshot. Send a comment heartbeat every 15 seconds. Cancel the reader on unmount or logout. Verify direct Compose delivery and, if a proxy is deployed, verify it again with proxy buffering off.

## Errors and public health

Use a stable envelope such as `{"error":{"code":"turn_busy","message":"An answer is already in progress.","requestId":"req_42"}}`. Never echo a stack, secret or upstream body. Include Retry-After for throttling. An accepted turn that later fails is communicated through events and state, not a second HTTP response.

| Status | Meaning and client behavior |
| --- | --- |
| 400, 413, 415, 422 | Invalid shape, oversize, wrong type or invalid value. Preserve safe input and show field errors. |
| 401, 403, 404 | Expired credential, denied operation or absent or foreign object. Require reauthentication or hide the embed. Do not reveal foreign identifiers. |
| 409, 410 | Stale state, conflicting key, busy turn or obsolete cursor. Refresh the affected state without duplicating input. |
| 429, 503 | Wait for the stated interval or offer recovery. Preserve the draft. |
| 500 | Log a redacted incident and show a safe reference with a retry action. |

`GET /health/live` returns minimal process health. `GET /health/ready` returns 200 or 503 based on configuration, schema, storage, local model and worker freshness. Neither endpoint makes a billable provider call. Treat remote degradation separately and keep the human interface usable. See [R15](rules.md#r15-delivery-and-recovery) and [R19](rules.md#r19-operations-and-privacy).
