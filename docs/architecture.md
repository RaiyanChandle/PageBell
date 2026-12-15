# Architecture and implementation decisions

[Guide](README.md) · [Tasks](task.md) · [Coverage](coverage.md) · [Progress](progress.md)

This is the proposed build for one small business. The stack fits the internship role and keeps the operational footprint small. Start with [P01](prd.md#p01-installation-and-sample-business) and [P03](prd.md#p03-live-answers-and-recovery) on Day 1. Treat every path below as a build target.

## Runtime

| Part | Choice | Responsibility |
| --- | --- | --- |
| Web app | Next.js App Router, React, strict TypeScript, Tailwind CSS, Node 24 LTS | Owner console, protected route handlers, widget assets, authenticated streams and health. Use the Node runtime for native SQLite access. |
| Widget | Small TypeScript entry compiled to one self-executing script by esbuild | Read its own tag, request admission, mount one Shadow DOM, render text safely and maintain session and stream state. No host framework or separate stylesheet. |
| Worker | Node process from the same image | Poll durable jobs. Keep one local embedding model warm. Run one indexing job in bounded batches and up to four answer streams. Prioritize visitor questions and yield between embedding batches. |
| Storage | SQLite with better-sqlite3, WAL and FTS5 | Shared local volume for transactional state, transcript search and normalized 384-dimensional vectors. No separate database server. |
| Model | Local MiniLM via Transformers.js, server-side Gemini Interactions API | Find evidence on CPU and stream constrained answers. See [AI design](ai.md). |
| Sample | Static HTTP server serving built shop HTML and a text PDF | Demonstrate truly separate origins and the identical script tag an owner receives. Never share owner cookies or private files with the shop. |

Pin compatible patched versions and image digests, commit the lockfile and verify native modules inside the Linux image on Day 1. Build on a Debian-based Node image. Use a non-root runtime, copy the exact native bindings, model assets and widget into the release image and verify the final image, including standalone output if used. This plan assumes one host, a local Docker named volume and modest traffic. SQLite WAL on a network share, serverless functions, replicas and unbounded vector scans are outside this design.

## Suggested repository

| Path | Contents |
| --- | --- |
| `AGENTS.md` and `docs/` | Instructions and this connected specification. |
| `src/app/` | Console routes, login, loading, error boundaries, API route handlers. |
| `src/server/` | Config, authentication, origin checks, services, database repositories, stream readers and validation. Mark imported modules server-only at the web boundary. |
| `src/core/` | Pure transition functions, request and event schemas, accounting and evidence validation shared by app and worker. |
| `src/worker/` | Job leases, PDF subprocess, local embedding, retrieval and Gemini adapter. |
| `widget/` and `public/widget.js` | Widget source and its reproducible output. Use a single public loader URL. |
| `db/migrations/` and `sample/` | Numbered SQL, shop source, sample articles and repeatable PDF generator. |
| `tests/` and `scripts/` | Unit, API, browser, offline model, live smoke, migration and release checks. |
| `Dockerfile`, `compose.yaml`, `.env.example`, `README.md` and `CHANGELOG.md` | The installation and release surface. |

Route handlers authenticate, parse input using shared schemas, call a domain service and serialize one of the documented responses. Each service owns its transaction and authorization invariants. Keep React components, SQL, prompt construction and provider parsing independent. Use dependency injection for time, model, embedding and event delivery in tests. Do not compile fixtures or a mock model into the runtime adapter.

## Startup

Compose builds the app image and the separate shop. A short-lived `init` service opens the named volume, migrates, creates the first owner and imports the sample through the same indexing functions used by the worker. Finish indexing before reporting sample success. Fail fast on incompatible schema, unreadable assets or invalid required configuration. A restart resumes interrupted initialization by stable keys. The worker and app start after a successful init. The app verifies a fresh worker heartbeat and model fingerprint for readiness. The sample uses the public app origin visible to the browser.

## One turn in detail

1. The web handler validates origin, token, ownership and input. The service checks a retry ID, rate limits and conversation version inside a short write transaction. It saves the visitor text, the job or human transition and the event before acknowledging the message.
2. A worker claims the job using a lease. It reads only active chunks, computes the query vector and selects evidence. A direct request for a person has already bypassed the queue. A weak match produces a local fallback.
3. With a strong match, the worker opens a real Gemini stream. It validates complete answer units and commits each accepted addition with its source and event. The transaction verifies the conversation version, active turn and source revisions again. The HTTP connection to the visitor is independent of the provider connection.
4. An authenticated route reads the event table after the client's cursor. Poll SQLite about every 200 ms while a feed is open and only fetch new rows. Flush SSE immediately. No proxy buffering, page cache or response compression that delays delivery. A slow or disconnected reader can reconnect.
5. The terminal transaction stores the authoritative answer or fallback, usage if available, gap if appropriate and terminal events. An owner takeover uses the same write lock to invalidate pending generation. Late model usage may complete the ledger independently. A closed browser does not trigger a second generation.

## Failure handling

| Failure | Behavior |
| --- | --- |
| Worker dies before calling Gemini | Reclaim after lease expiry with a bounded retry. A worker checks the lease owner before any commit. |
| Worker dies after a call may have begun | Mark the attempt incomplete on recovery. Never automatically rebill a turn. Invalidate partial output and offer a person if control still belongs to the assistant. |
| Worker unavailable | Keep the console and human API up. Surface degraded status. Route new accepted bot questions to the service fallback if the heartbeat is stale. On snapshot and feed reads, the web service also reconciles stranded bot turns when both the heartbeat and their job leases have expired. Recheck under the write lock, invalidate work, queue help once and mark any attempted call incomplete. |
| Write fails or disk fills | Roll back the whole operation. Return a retryable error, preserve drafts and surface storage health. No successful response for an uncommitted action. |
| Feed connection drops | Reconnect by cursor and reconcile from a snapshot if necessary. Do not replay POSTs with new IDs. |
| Owner replaces an article mid-answer | Detect revision change before further output. Withdraw the draft and use a safe fallback. Historical final answers retain their original citations. |

## Boundaries worth documenting

The owner console uses its own first-party session. The widget never receives that session. Host pages are trusted to hold their visitors’ tab credentials. A Shadow DOM reduces CSS collisions and does not isolate hostile host scripts. Public site keys identify a site and grant no transcript access. All browser traffic outside loopback requires TLS. Google receives selected text. The local index, PDF files during extraction, transcripts and costs stay on the operator’s host. See [R02](rules.md#r02-configuration-and-secrets), [R04](rules.md#r04-website-admission), [R05](rules.md#r05-visitor-boundary) and [R19](rules.md#r19-operations-and-privacy).
