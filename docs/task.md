# Five-day task plan

[Guide](README.md) · [Coverage](coverage.md) · [Progress](progress.md)

**14–18 December 2026 · Asia/Kolkata**  
[Day 1](#day-1) · [Day 2](#day-2) · [Day 3](#day-3) · [Day 4](#day-4) · [Day 5](#day-5)

Read [AGENTS.md](../AGENTS.md) first. Work down the assigned day. Each task includes an action, completion evidence and direct links to its requirements, sentence-based flows, rules and checks. Use [coverage](coverage.md) for reverse lookup and [progress](progress.md) to record results.

Dependencies identify the usual build order. A blocked live check does not prevent independent development with fixtures. Keep the live gate open. Complete the day's final report task even when earlier work is unfinished. Never tick a task just because its calendar day ended.

## Day 1

**Monday 14 December · Architecture and the first working chat**

[Architecture](architecture.md) · [Schema](schema.md) · [API](api.md) · [AI](ai.md) · [Sample Data](sample-data.md)

**Day gate**  
A submitted question on the separate shop page produces a real Gemini answer tied to a stored source. Save the first successful end-to-end trace. A provider fixture may unblock development but cannot clear the live gate.

### T11 Set up the repository and build checks

- [x] Initialize local version control if absent. Scaffold strict Next.js, TypeScript, Tailwind, widget build, test runner and the operator README. Exclude secrets and private evidence.

**Evidence**  
A clean dependency install, type check and production build run. Save the tool versions, lockfile and commands.

[Start here](../AGENTS.md) · No prerequisite.  
**Flow** [F01](flows.md#f01-install-the-shop) [F17](flows.md#f17-rehearse-the-release) · **Rules** [R01](rules.md#r01-scope-and-ownership) [R02](rules.md#r02-configuration-and-secrets) [R20](rules.md#r20-installation-integrity)  
**Requirements** [P01](prd.md#p01-installation-and-sample-business) [P11](prd.md#p11-reliability-and-release) · **Checks** [V16](tests.md#v16-release-rehearsal)

### T12 Create the data model and first migration

- [x] Implement the site, access, article, conversation, event, job and accounting schema with indexes. Start isolated test databases and a migration runner.

**Evidence**  
Apply migrations twice. Preserve data and reject invalid relationships. Save schema checks and repeat-run output.

**After** [T11](#t11-set-up-the-repository-and-build-checks) · **Schema** [S01](schema.md#s01-sites-and-access) [S02](schema.md#s02-articles-and-vectors) [S03](schema.md#s03-conversations-and-search) [S04](schema.md#s04-work-and-accounting)  
**Flow** [F01](flows.md#f01-install-the-shop) [F09](flows.md#f09-locate-a-conversation) · **Rules** [R01](rules.md#r01-scope-and-ownership) [R03](rules.md#r03-owner-boundary) [R14](rules.md#r14-exactly-one-accepted-action) [R20](rules.md#r20-installation-integrity)  
**Requirements** [P01](prd.md#p01-installation-and-sample-business) [P07](prd.md#p07-transcript-console) [P10](prd.md#p10-access-and-operational-safety) · **Checks** [V01](tests.md#v01-installation-and-seed) [V13](tests.md#v13-authentication-and-privacy)

### T13 Bring up the first local shop

- [x] Create the local Compose skeleton, validate configuration, provision the first owner securely and serve the sample from its own origin. Load A1 as a real stored source using a repeatable importer.

**Evidence**  
The shop, application and database start. A restart leaves a single A1 and owner. Record origins and health output. Extend the importer on Day 2.

**After** [T12](#t12-create-the-data-model-and-first-migration) · **Schema** [S01](schema.md#s01-sites-and-access) [S02](schema.md#s02-articles-and-vectors)  
**Flow** [F01](flows.md#f01-install-the-shop) [F08](flows.md#f08-sign-in-and-sign-out) · **Rules** [R02](rules.md#r02-configuration-and-secrets) [R03](rules.md#r03-owner-boundary) [R04](rules.md#r04-website-admission) [R20](rules.md#r20-installation-integrity)  
**Requirements** [P01](prd.md#p01-installation-and-sample-business) [P10](prd.md#p10-access-and-operational-safety) · **Checks** [V01](tests.md#v01-installation-and-seed) [V13](tests.md#v13-authentication-and-privacy)

### T14 Prove the Gemini connection early

- [x] Build the typed provider adapter with server-only environment validation, streaming parser, structured answer contract and usage extraction. Exercise the specified model on synthetic evidence.

**Evidence**  
Save a redacted real event sequence and model ID or document the access blocker. A deterministic split-frame test must also pass.

**After** [T11](#t11-set-up-the-repository-and-build-checks) · **Schema** [S04](schema.md#s04-work-and-accounting)  
**Flow** [F03](flows.md#f03-ask-a-supported-question) [F16](flows.md#f16-recover-from-service-limits) · **Rules** [R02](rules.md#r02-configuration-and-secrets) [R09](rules.md#r09-provider-boundary) [R10](rules.md#r10-supported-answers-only) [R16](rules.md#r16-honest-analytics)  
**Requirements** [P03](prd.md#p03-live-answers-and-recovery) [P05](prd.md#p05-grounding-and-gaps) [P09](prd.md#p09-usage-and-cost) · **Checks** [V03](tests.md#v03-streaming-from-provider-to-widget) [V14](tests.md#v14-request-limits-and-failure-behavior)

### T15 Connect the first complete turn

- [x] Implement approved bootstrap, visitor capability, saved message, leased answer job, verified units and a fetch stream. Use a minimal script loader on the shop. Restrict first-day evidence to stored A1 pending local ranking.

**Evidence**  
Ask about a flat repair in the real widget. A single $18 answer with Service prices appears in the database and browser. Capture first-unit timing and a denied-origin check.

**After** [T13](#t13-bring-up-the-first-local-shop) [T14](#t14-prove-the-gemini-connection-early) · **Schema** [S01](schema.md#s01-sites-and-access) [S03](schema.md#s03-conversations-and-search) [S04](schema.md#s04-work-and-accounting)  
**Flow** [F02](flows.md#f02-open-an-embedded-widget) [F03](flows.md#f03-ask-a-supported-question) · **Rules** [R04](rules.md#r04-website-admission) [R05](rules.md#r05-visitor-boundary) [R10](rules.md#r10-supported-answers-only) [R11](rules.md#r11-citation-integrity) [R14](rules.md#r14-exactly-one-accepted-action) [R15](rules.md#r15-delivery-and-recovery)  
**Requirements** [P02](prd.md#p02-embed-on-an-existing-website) [P03](prd.md#p03-live-answers-and-recovery) [P10](prd.md#p10-access-and-operational-safety) · **Checks** [V02](tests.md#v02-embedding-and-access) [V03](tests.md#v03-streaming-from-provider-to-widget)

### T16 Write the Monday report

- [x] Record what actually ran, the first technical obstacle or lesson, and Tuesday’s ingestion plan. Follow the closeout procedure even if Gemini access is blocked.

**Evidence**  
Create `docs/reports/2026-12-14.md` with the five portal fields and update the progress record.

[Closeout procedure](reports/README.md) · Always run, including blocked days.  
**Flow** [F18](flows.md#f18-close-a-working-day) · **Rules** [R21](rules.md#r21-daily-reporting)  
**Requirements** [P12](prd.md#p12-evidence-and-reporting) · **Checks** [V17](tests.md#v17-daily-records-and-final-handoff)

## Day 2

**Tuesday 15 December · Knowledge and the visitor experience**

[AI](ai.md) · [Sample Data](sample-data.md) · [UX](ux.md) · [API](api.md)

**Day gate**  
All five sample articles use real local retrieval. Verify a known price, a PDF citation, an unknown question and reconnection without a second charge. Save the calibration results.

### T21 Build the local vector pipeline

- [x] Package the pinned local model. Normalize content, retain complete answer blocks, tokenize, embed and store versioned chunks. Implement active-site retrieval and deterministic ranking. Replace the Day 1 evidence shortcut.

**Evidence**  
An offline embedding test produces normalized 384-value vectors. Save scores for a known question and unrelated material. No sample-specific retrieval branch remains.

**After** [T12](#t12-create-the-data-model-and-first-migration) [T13](#t13-bring-up-the-first-local-shop) · **Schema** [S02](schema.md#s02-articles-and-vectors)  
**Flow** [F03](flows.md#f03-ask-a-supported-question) [F10](flows.md#f10-add-an-faq-or-text-article) [F12](flows.md#f12-replace-or-retire-knowledge) · **Rules** [R07](rules.md#r07-publishing-and-uploads) [R08](rules.md#r08-retrieval-boundary) [R10](rules.md#r10-supported-answers-only)  
**Requirements** [P04](prd.md#p04-knowledge-that-owners-can-change) [P05](prd.md#p05-grounding-and-gaps) · **Checks** [V05](tests.md#v05-knowledge-changes-and-local-retrieval)

### T22 Implement three ingestion paths

- [x] Support FAQ, pasted text and constrained PDF extraction through the publication service. Process pending revisions, warnings, failed replacement and retirement. Generate the two-page policy PDF and finish the A1–A5 seed.

**Evidence**  
All five articles are searchable on a fresh setup. A valid page-two answer, invalid PDF and failed edit each preserve the correct state. Save article and page evidence.

**After** [T21](#t21-build-the-local-vector-pipeline) · **Schema** [S02](schema.md#s02-articles-and-vectors) [S04](schema.md#s04-work-and-accounting)  
**Flow** [F10](flows.md#f10-add-an-faq-or-text-article) [F11](flows.md#f11-upload-a-pdf) [F12](flows.md#f12-replace-or-retire-knowledge) · **Rules** [R06](rules.md#r06-resource-limits) [R07](rules.md#r07-publishing-and-uploads) [R08](rules.md#r08-retrieval-boundary) [R11](rules.md#r11-citation-integrity)  
**Requirements** [P01](prd.md#p01-installation-and-sample-business) [P04](prd.md#p04-knowledge-that-owners-can-change) · **Checks** [V01](tests.md#v01-installation-and-seed) [V05](tests.md#v05-knowledge-changes-and-local-retrieval) [V06](tests.md#v06-pdf-ingestion)

### T23 Ground and cite live answers

- [x] Connect ranked evidence to Gemini. Validate complete streamed units and attach immutable citation snapshots. Calibrate retrieval on sample and held-out prompts. Test revision changes during generation.

**Evidence**  
Record expected versus actual source, score and wording for each supported case. A new owner fact works without code edits and an old transcript retains its source.

**After** [T14](#t14-prove-the-gemini-connection-early) [T15](#t15-connect-the-first-complete-turn) [T22](#t22-implement-three-ingestion-paths) · **Schema** [S02](schema.md#s02-articles-and-vectors) [S03](schema.md#s03-conversations-and-search) [S04](schema.md#s04-work-and-accounting)  
**Flow** [F03](flows.md#f03-ask-a-supported-question) [F11](flows.md#f11-upload-a-pdf) [F12](flows.md#f12-replace-or-retire-knowledge) · **Rules** [R08](rules.md#r08-retrieval-boundary) [R09](rules.md#r09-provider-boundary) [R10](rules.md#r10-supported-answers-only) [R11](rules.md#r11-citation-integrity) [R14](rules.md#r14-exactly-one-accepted-action)  
**Requirements** [P03](prd.md#p03-live-answers-and-recovery) [P04](prd.md#p04-knowledge-that-owners-can-change) [P05](prd.md#p05-grounding-and-gaps) · **Checks** [V03](tests.md#v03-streaming-from-provider-to-widget) [V05](tests.md#v05-knowledge-changes-and-local-retrieval) [V08](tests.md#v08-grounding-and-abuse-resistance)

### T24 Handle uncertainty and requests for help

- [x] Implement local abstention, empty model output, explicit human intent and operational failure paths. Commit the fallback, gap when applicable, queue state and events atomically.

**Evidence**  
Unknown pad price creates one open gap and one waiting thread. A direct request creates no gap. A simulated timeout has a distinct notice and service reason.

**After** [T15](#t15-connect-the-first-complete-turn) [T21](#t21-build-the-local-vector-pipeline) · **Schema** [S03](schema.md#s03-conversations-and-search) [S04](schema.md#s04-work-and-accounting)  
**Flow** [F05](flows.md#f05-handle-a-missing-answer) [F06](flows.md#f06-ask-for-or-take-control) [F16](flows.md#f16-recover-from-service-limits) · **Rules** [R10](rules.md#r10-supported-answers-only) [R12](rules.md#r12-handover-reasons-and-gaps) [R13](rules.md#r13-conversation-control) [R14](rules.md#r14-exactly-one-accepted-action)  
**Requirements** [P05](prd.md#p05-grounding-and-gaps) [P06](prd.md#p06-human-support) [P09](prd.md#p09-usage-and-cost) · **Checks** [V07](tests.md#v07-gaps-and-handover-intent) [V14](tests.md#v14-request-limits-and-failure-behavior)

### T25 Finish the embeddable experience

- [ ] Build the isolated launcher, mobile panel, greeting, processing disclosure, source details, waiting and failure states. Support keyboard and screen-reader interaction and explicit human requests during generation.

**Evidence**  
Collect a mobile and desktop check, keyboard path and single-tag test on a separate page. Confirm host CSS does not escape in either direction.

**After** [T23](#t23-ground-and-cite-live-answers) [T24](#t24-handle-uncertainty-and-requests-for-help)  
**Flow** [F02](flows.md#f02-open-an-embedded-widget) [F03](flows.md#f03-ask-a-supported-question) [F05](flows.md#f05-handle-a-missing-answer) [F06](flows.md#f06-ask-for-or-take-control) · **Rules** [R04](rules.md#r04-website-admission) [R05](rules.md#r05-visitor-boundary) [R11](rules.md#r11-citation-integrity) [R17](rules.md#r17-accessibility-and-isolation)  
**Requirements** [P02](prd.md#p02-embed-on-an-existing-website) [P03](prd.md#p03-live-answers-and-recovery) [P06](prd.md#p06-human-support) · **Checks** [V02](tests.md#v02-embedding-and-access) [V07](tests.md#v07-gaps-and-handover-intent)

### T26 Make reconnects safe

- [x] Add replay cursors, message reconciliation, stale cursor recovery, backoff, token expiry, idempotency and stream cleanup. Simulate losing the connection before acknowledgment and after one unit.

**Evidence**  
Save proof of one accepted question, at most one upstream attempt and one visible outcome per retry sequence.

**After** [T15](#t15-connect-the-first-complete-turn) [T25](#t25-finish-the-embeddable-experience) · **Schema** [S01](schema.md#s01-sites-and-access) [S03](schema.md#s03-conversations-and-search)  
**Flow** [F04](flows.md#f04-reconnect-without-losing-a-turn) [F16](flows.md#f16-recover-from-service-limits) · **Rules** [R05](rules.md#r05-visitor-boundary) [R06](rules.md#r06-resource-limits) [R14](rules.md#r14-exactly-one-accepted-action) [R15](rules.md#r15-delivery-and-recovery)  
**Requirements** [P02](prd.md#p02-embed-on-an-existing-website) [P03](prd.md#p03-live-answers-and-recovery) [P10](prd.md#p10-access-and-operational-safety) · **Checks** [V04](tests.md#v04-retries-and-reconnect) [V14](tests.md#v14-request-limits-and-failure-behavior)

### T27 Write the Tuesday report

- [x] Record measured retrieval and widget results, gaps still open and Wednesday’s console priorities. Separate live checks from fixture checks.

**Evidence**  
Create `docs/reports/2026-12-15.md` and update the progress record.

[Closeout procedure](reports/README.md) · Always run, including blocked days.  
**Flow** [F18](flows.md#f18-close-a-working-day) · **Rules** [R21](rules.md#r21-daily-reporting)  
**Requirements** [P12](prd.md#p12-evidence-and-reporting) · **Checks** [V17](tests.md#v17-daily-records-and-final-handoff)

## Day 3

**Wednesday 16 December · The owner console and human handover**

[UX](ux.md) · [API](api.md) · [Schema](schema.md) · [Sample Data](sample-data.md)

**Day gate**  
A signed-in owner can find and answer a waiting visitor, publish a new fact, control the embed and reconcile usage without editing code. Save measured reply latency.

### T31 Protect the owner console

- [ ] Build login, logout, throttling, session expiry, CSRF checks, access middleware and the responsive console shell. Protect all private API routes and feeds independently.

**Evidence**  
Save passing unauthorized, cross-site and sign-out cases, including another tab and direct API access.

**After** [T12](#t12-create-the-data-model-and-first-migration) [T13](#t13-bring-up-the-first-local-shop) · **Schema** [S01](schema.md#s01-sites-and-access)  
**Flow** [F08](flows.md#f08-sign-in-and-sign-out) [F16](flows.md#f16-recover-from-service-limits) · **Rules** [R02](rules.md#r02-configuration-and-secrets) [R03](rules.md#r03-owner-boundary) [R06](rules.md#r06-resource-limits) [R17](rules.md#r17-accessibility-and-isolation)  
**Requirements** [P07](prd.md#p07-transcript-console) [P10](prd.md#p10-access-and-operational-safety) · **Checks** [V13](tests.md#v13-authentication-and-privacy) [V14](tests.md#v14-request-limits-and-failure-behavior)

### T32 Build the searchable inbox

- [ ] Show waiting reasons and live counts, searchable transcripts, source snapshots, filters, pagination, message anchors and empty or error states. Reconnect without losing the owner’s place.

**Evidence**  
Find an older message among more than 50, follow a citation and observe a new request without refresh. Save search and isolation checks.

**After** [T24](#t24-handle-uncertainty-and-requests-for-help) [T26](#t26-make-reconnects-safe) [T31](#t31-protect-the-owner-console) · **Schema** [S03](schema.md#s03-conversations-and-search)  
**Flow** [F04](flows.md#f04-reconnect-without-losing-a-turn) [F05](flows.md#f05-handle-a-missing-answer) [F09](flows.md#f09-locate-a-conversation) · **Rules** [R03](rules.md#r03-owner-boundary) [R11](rules.md#r11-citation-integrity) [R12](rules.md#r12-handover-reasons-and-gaps) [R15](rules.md#r15-delivery-and-recovery)  
**Requirements** [P06](prd.md#p06-human-support) [P07](prd.md#p07-transcript-console) · **Checks** [V04](tests.md#v04-retries-and-reconnect) [V10](tests.md#v10-transcript-accuracy)

### T33 Complete human control in both directions

- [ ] Implement atomic takeover, late-answer cancellation, human reply, visitor follow-up, return to AI, close and fresh chat. Guard writes with version checks across tabs.

**Evidence**  
Record a real owner reply reaching a second browser within two seconds. Verify no new AI turns while waiting or human, including race cases.

**After** [T32](#t32-build-the-searchable-inbox) · **Schema** [S03](schema.md#s03-conversations-and-search) [S04](schema.md#s04-work-and-accounting)  
**Flow** [F06](flows.md#f06-ask-for-or-take-control) [F07](flows.md#f07-reply-and-finish-a-conversation) · **Rules** [R12](rules.md#r12-handover-reasons-and-gaps) [R13](rules.md#r13-conversation-control) [R14](rules.md#r14-exactly-one-accepted-action) [R15](rules.md#r15-delivery-and-recovery)  
**Requirements** [P06](prd.md#p06-human-support) [P07](prd.md#p07-transcript-console) · **Checks** [V07](tests.md#v07-gaps-and-handover-intent) [V09](tests.md#v09-transfer-and-latency)

### T34 Give owners control of knowledge

- [ ] Build list, inspect, create, edit, replace, retry and retire screens. Show publication status, prior live revision, extraction warnings and correction actions.

**Evidence**  
Complete the helmet scenario from the console, add pasted facts and a new PDF and save evidence of a rejected file and valid recovery.

**After** [T22](#t22-implement-three-ingestion-paths) [T31](#t31-protect-the-owner-console) · **Schema** [S02](schema.md#s02-articles-and-vectors)  
**Flow** [F10](flows.md#f10-add-an-faq-or-text-article) [F11](flows.md#f11-upload-a-pdf) [F12](flows.md#f12-replace-or-retire-knowledge) · **Rules** [R03](rules.md#r03-owner-boundary) [R06](rules.md#r06-resource-limits) [R07](rules.md#r07-publishing-and-uploads) [R08](rules.md#r08-retrieval-boundary) [R11](rules.md#r11-citation-integrity)  
**Requirements** [P04](prd.md#p04-knowledge-that-owners-can-change) · **Checks** [V05](tests.md#v05-knowledge-changes-and-local-retrieval) [V06](tests.md#v06-pdf-ingestion)

### T35 Ship appearance and origin settings

- [ ] Build preview, validation, exact origin editing, revocation, timezone and one-click tag copy with manual fallback. Generate the real public origin and site key.

**Evidence**  
Save a theme, add a second origin and revoke it during a session. Record that the denied host shows no launcher after reload and old credentials fail.

**After** [T25](#t25-finish-the-embeddable-experience) [T31](#t31-protect-the-owner-console) · **Schema** [S01](schema.md#s01-sites-and-access)  
**Flow** [F13](flows.md#f13-brand-the-launcher) [F14](flows.md#f14-authorize-another-website) · **Rules** [R04](rules.md#r04-website-admission) [R05](rules.md#r05-visitor-boundary) [R17](rules.md#r17-accessibility-and-isolation) [R18](rules.md#r18-settings-integrity)  
**Requirements** [P02](prd.md#p02-embed-on-an-existing-website) [P08](prd.md#p08-owner-settings) [P10](prd.md#p10-access-and-operational-safety) · **Checks** [V02](tests.md#v02-embedding-and-access) [V11](tests.md#v11-settings-and-website-admission)

### T36 Build usage and unanswered views

- [ ] Wire the call ledger into sender and token totals, estimates and incomplete call indicators. Add date filters, gap reasons, search, transcript jump, resolve and reopen.

**Evidence**  
Reconcile a known dataset with the UI, including zero calls and partial costs. Resolve a gap after publishing an FAQ without changing historical totals.

**After** [T23](#t23-ground-and-cite-live-answers) [T24](#t24-handle-uncertainty-and-requests-for-help) [T32](#t32-build-the-searchable-inbox) [T34](#t34-give-owners-control-of-knowledge) · **Schema** [S03](schema.md#s03-conversations-and-search) [S04](schema.md#s04-work-and-accounting)  
**Flow** [F05](flows.md#f05-handle-a-missing-answer) [F09](flows.md#f09-locate-a-conversation) [F15](flows.md#f15-understand-spend-and-close-a-gap) · **Rules** [R11](rules.md#r11-citation-integrity) [R12](rules.md#r12-handover-reasons-and-gaps) [R16](rules.md#r16-honest-analytics)  
**Requirements** [P05](prd.md#p05-grounding-and-gaps) [P09](prd.md#p09-usage-and-cost) · **Checks** [V07](tests.md#v07-gaps-and-handover-intent) [V12](tests.md#v12-usage-accuracy)

### T37 Write the Wednesday report

- [ ] Describe the console tasks actually completed, observed reply timing, unresolved handover issues and Thursday’s security and packaging work.

**Evidence**  
Create `docs/reports/2026-12-16.md` and update the progress record.

[Closeout procedure](reports/README.md) · Always run, including blocked days.  
**Flow** [F18](flows.md#f18-close-a-working-day) · **Rules** [R21](rules.md#r21-daily-reporting)  
**Requirements** [P12](prd.md#p12-evidence-and-reporting) · **Checks** [V17](tests.md#v17-daily-records-and-final-handoff)

## Day 4

**Thursday 17 December · Packaging, security and tests**

[Release](release.md) · [Rules](rules.md) · [Tests](tests.md) · [Architecture](architecture.md)

**Day gate**  
A fresh Compose environment runs the shop, console and worker. Deterministic and browser tests cover normal, adversarial and failure paths. List open risks before the release rehearsal.

### T41 Harden the deployment

- [ ] Finish the production Docker image, named volume, migrations, seed flag, health dependencies, static shop and additional test host. Verify offline model startup, non-root paths and release build assets.

**Evidence**  
From a fresh volume show repeatable Compose startup, usable sample, empty-business mode and retained edits after restart. Save versioned logs.

**After** [T22](#t22-implement-three-ingestion-paths) [T31](#t31-protect-the-owner-console) [T35](#t35-ship-appearance-and-origin-settings) · **Schema** [S01](schema.md#s01-sites-and-access) [S02](schema.md#s02-articles-and-vectors)  
**Flow** [F01](flows.md#f01-install-the-shop) [F17](flows.md#f17-rehearse-the-release) · **Rules** [R01](rules.md#r01-scope-and-ownership) [R02](rules.md#r02-configuration-and-secrets) [R07](rules.md#r07-publishing-and-uploads) [R19](rules.md#r19-operations-and-privacy) [R20](rules.md#r20-installation-integrity)  
**Requirements** [P01](prd.md#p01-installation-and-sample-business) [P11](prd.md#p11-reliability-and-release) · **Checks** [V01](tests.md#v01-installation-and-seed) [V15](tests.md#v15-operational-recovery) [V16](tests.md#v16-release-rehearsal)

### T42 Audit access and resource boundaries

- [ ] Complete per-visitor and IP limits, validation and upload budgets. Review CORS, session scope, origin revocation, owner CSRF, injection-safe rendering and secrets at all server and browser boundaries.

**Evidence**  
Record the limit matrix, unauthorized cases, cross-site isolation checks and secret scans. All rejected requests must have zero unintended effects.

**After** [T26](#t26-make-reconnects-safe) [T31](#t31-protect-the-owner-console) [T35](#t35-ship-appearance-and-origin-settings) · **Schema** [S01](schema.md#s01-sites-and-access)  
**Flow** [F02](flows.md#f02-open-an-embedded-widget) [F08](flows.md#f08-sign-in-and-sign-out) [F14](flows.md#f14-authorize-another-website) [F16](flows.md#f16-recover-from-service-limits) · **Rules** [R02](rules.md#r02-configuration-and-secrets) [R03](rules.md#r03-owner-boundary) [R04](rules.md#r04-website-admission) [R05](rules.md#r05-visitor-boundary) [R06](rules.md#r06-resource-limits) [R07](rules.md#r07-publishing-and-uploads) [R17](rules.md#r17-accessibility-and-isolation)  
**Requirements** [P02](prd.md#p02-embed-on-an-existing-website) [P10](prd.md#p10-access-and-operational-safety) · **Checks** [V02](tests.md#v02-embedding-and-access) [V11](tests.md#v11-settings-and-website-admission) [V13](tests.md#v13-authentication-and-privacy) [V14](tests.md#v14-request-limits-and-failure-behavior)

### T43 Prove recovery and visibility

- [ ] Implement redacted structured logs, detailed owner health, worker leases, backup, restore and private password reset. Test provider errors, worker crashes, failed SQL writes and stale sessions.

**Evidence**  
Save sanitized failure examples and a successful restore on isolated data. Show human messaging still works during provider degradation.

**After** [T33](#t33-complete-human-control-in-both-directions) [T41](#t41-harden-the-deployment) · **Schema** [S04](schema.md#s04-work-and-accounting)  
**Flow** [F04](flows.md#f04-reconnect-without-losing-a-turn) [F08](flows.md#f08-sign-in-and-sign-out) [F16](flows.md#f16-recover-from-service-limits) [F17](flows.md#f17-rehearse-the-release) · **Rules** [R03](rules.md#r03-owner-boundary) [R14](rules.md#r14-exactly-one-accepted-action) [R15](rules.md#r15-delivery-and-recovery) [R19](rules.md#r19-operations-and-privacy) [R20](rules.md#r20-installation-integrity)  
**Requirements** [P10](prd.md#p10-access-and-operational-safety) [P11](prd.md#p11-reliability-and-release) · **Checks** [V04](tests.md#v04-retries-and-reconnect) [V14](tests.md#v14-request-limits-and-failure-behavior) [V15](tests.md#v15-operational-recovery)

### T44 Run the automated regression suite

- [ ] Complete and run deterministic tests for retrieval, PDF, citations, streaming, refusal, handover, races, transcript search, settings and usage against the real API and temporary storage.

**Evidence**  
Record commands, totals, failures and retests. Include delayed SSE chunks, duplicate sends, takeover during an answer and a retired revision.

**After** [T33](#t33-complete-human-control-in-both-directions) [T34](#t34-give-owners-control-of-knowledge) [T35](#t35-ship-appearance-and-origin-settings) [T36](#t36-build-usage-and-unanswered-views) · **Schema** [S02](schema.md#s02-articles-and-vectors) [S03](schema.md#s03-conversations-and-search) [S04](schema.md#s04-work-and-accounting)  
**Flow** [F03](flows.md#f03-ask-a-supported-question) [F04](flows.md#f04-reconnect-without-losing-a-turn) [F05](flows.md#f05-handle-a-missing-answer) [F07](flows.md#f07-reply-and-finish-a-conversation) [F09](flows.md#f09-locate-a-conversation) [F12](flows.md#f12-replace-or-retire-knowledge) [F13](flows.md#f13-brand-the-launcher) [F15](flows.md#f15-understand-spend-and-close-a-gap) · **Rules** [R08](rules.md#r08-retrieval-boundary) [R10](rules.md#r10-supported-answers-only) [R11](rules.md#r11-citation-integrity) [R12](rules.md#r12-handover-reasons-and-gaps) [R13](rules.md#r13-conversation-control) [R14](rules.md#r14-exactly-one-accepted-action) [R15](rules.md#r15-delivery-and-recovery) [R16](rules.md#r16-honest-analytics) [R18](rules.md#r18-settings-integrity)  
**Requirements** [P03](prd.md#p03-live-answers-and-recovery) [P04](prd.md#p04-knowledge-that-owners-can-change) [P05](prd.md#p05-grounding-and-gaps) [P06](prd.md#p06-human-support) [P07](prd.md#p07-transcript-console) [P08](prd.md#p08-owner-settings) [P09](prd.md#p09-usage-and-cost) · **Checks** [V03](tests.md#v03-streaming-from-provider-to-widget) [V04](tests.md#v04-retries-and-reconnect) [V05](tests.md#v05-knowledge-changes-and-local-retrieval) [V06](tests.md#v06-pdf-ingestion) [V07](tests.md#v07-gaps-and-handover-intent) [V09](tests.md#v09-transfer-and-latency) [V10](tests.md#v10-transcript-accuracy) [V11](tests.md#v11-settings-and-website-admission) [V12](tests.md#v12-usage-accuracy)

### T45 Run the reviewer journeys

- [ ] Use the Compose stack and separate browsers. Try a new website, new FAQ, pasted material, PDF, unanswered question, human takeover, reconnect, brand change and cost reconciliation.

**Evidence**  
Save the browser matrix and all ten connected reply timings. Investigate any result over two seconds. Test mobile, keyboard and empty states.

**After** [T41](#t41-harden-the-deployment) [T42](#t42-audit-access-and-resource-boundaries) [T44](#t44-run-the-automated-regression-suite)  
**Flow** [F02](flows.md#f02-open-an-embedded-widget) [F05](flows.md#f05-handle-a-missing-answer) [F06](flows.md#f06-ask-for-or-take-control) [F07](flows.md#f07-reply-and-finish-a-conversation) [F10](flows.md#f10-add-an-faq-or-text-article) [F11](flows.md#f11-upload-a-pdf) [F13](flows.md#f13-brand-the-launcher) [F14](flows.md#f14-authorize-another-website) [F15](flows.md#f15-understand-spend-and-close-a-gap) · **Rules** [R04](rules.md#r04-website-admission) [R07](rules.md#r07-publishing-and-uploads) [R12](rules.md#r12-handover-reasons-and-gaps) [R13](rules.md#r13-conversation-control) [R15](rules.md#r15-delivery-and-recovery) [R16](rules.md#r16-honest-analytics) [R17](rules.md#r17-accessibility-and-isolation)  
**Requirements** [P01](prd.md#p01-installation-and-sample-business) [P02](prd.md#p02-embed-on-an-existing-website) [P04](prd.md#p04-knowledge-that-owners-can-change) [P05](prd.md#p05-grounding-and-gaps) [P06](prd.md#p06-human-support) [P08](prd.md#p08-owner-settings) [P09](prd.md#p09-usage-and-cost) · **Checks** [V02](tests.md#v02-embedding-and-access) [V05](tests.md#v05-knowledge-changes-and-local-retrieval) [V06](tests.md#v06-pdf-ingestion) [V07](tests.md#v07-gaps-and-handover-intent) [V09](tests.md#v09-transfer-and-latency) [V11](tests.md#v11-settings-and-website-admission) [V12](tests.md#v12-usage-accuracy)

### T46 Write the Thursday report

- [ ] Record the actual automated and browser results, recovery checks and remaining release risks. Identify Friday’s first priority.

**Evidence**  
Create `docs/reports/2026-12-17.md` and update the progress record.

[Closeout procedure](reports/README.md) · Always run, including blocked days.  
**Flow** [F18](flows.md#f18-close-a-working-day) · **Rules** [R21](rules.md#r21-daily-reporting)  
**Requirements** [P12](prd.md#p12-evidence-and-reporting) · **Checks** [V17](tests.md#v17-daily-records-and-final-handoff)

## Day 5

**Friday 18 December · Verification and release**

[Tests](tests.md) · [Release](release.md) · [Reports](reports/README.md)

**Day gate**  
Rerun the final archive from its README alone. Record the actual cold-install time, human reply times, model access, limitations and checksum. Complete the report and summary even if the release gate remains blocked.

### T51 Challenge every safety claim

- [ ] Try false prices, unrelated near matches, hidden instructions in articles and PDFs, invented policies and conflicting evidence. Inspect the incremental output. Fix failures, add regression cases and repeat with the selected live model.

**Evidence**  
Record the adversarial results, remaining limitations and actual provider access. No unsafe price may appear at any point in the transcript or stream.

**After** [T42](#t42-audit-access-and-resource-boundaries) [T44](#t44-run-the-automated-regression-suite) · **Schema** [S02](schema.md#s02-articles-and-vectors) [S03](schema.md#s03-conversations-and-search)  
**Flow** [F03](flows.md#f03-ask-a-supported-question) [F05](flows.md#f05-handle-a-missing-answer) [F16](flows.md#f16-recover-from-service-limits) · **Rules** [R08](rules.md#r08-retrieval-boundary) [R09](rules.md#r09-provider-boundary) [R10](rules.md#r10-supported-answers-only) [R11](rules.md#r11-citation-integrity) [R12](rules.md#r12-handover-reasons-and-gaps) [R19](rules.md#r19-operations-and-privacy)  
**Requirements** [P03](prd.md#p03-live-answers-and-recovery) [P05](prd.md#p05-grounding-and-gaps) [P10](prd.md#p10-access-and-operational-safety) · **Checks** [V03](tests.md#v03-streaming-from-provider-to-widget) [V07](tests.md#v07-gaps-and-handover-intent) [V08](tests.md#v08-grounding-and-abuse-resistance) [V14](tests.md#v14-request-limits-and-failure-behavior)

### T52 Review every screen and instruction

- [ ] Check loading, empty, error, mobile and keyboard paths, owner and visitor wording, disclosures and labels. Complete the root README, CHANGELOG and operator recovery instructions. Review dependencies, code and sample copy.

**Evidence**  
Save a copy and accessibility review. A second reader can identify install, configuration, usage, troubleshooting, backup and removal from the README alone.

**After** [T43](#t43-prove-recovery-and-visibility) [T45](#t45-run-the-reviewer-journeys) [T51](#t51-challenge-every-safety-claim)  
**Flow** [F01](flows.md#f01-install-the-shop) [F02](flows.md#f02-open-an-embedded-widget) [F08](flows.md#f08-sign-in-and-sign-out) [F09](flows.md#f09-locate-a-conversation) [F13](flows.md#f13-brand-the-launcher) [F17](flows.md#f17-rehearse-the-release) · **Rules** [R01](rules.md#r01-scope-and-ownership) [R17](rules.md#r17-accessibility-and-isolation) [R18](rules.md#r18-settings-integrity) [R19](rules.md#r19-operations-and-privacy) [R20](rules.md#r20-installation-integrity)  
**Requirements** [P02](prd.md#p02-embed-on-an-existing-website) [P07](prd.md#p07-transcript-console) [P08](prd.md#p08-owner-settings) [P11](prd.md#p11-reliability-and-release) · **Checks** [V02](tests.md#v02-embedding-and-access) [V10](tests.md#v10-transcript-accuracy) [V11](tests.md#v11-settings-and-website-admission) [V16](tests.md#v16-release-rehearsal)

### T53 Build the versioned archive

- [ ] Run all quality commands and the authorized live check. Create the release ZIP from an allowlist with an external checksum. Inspect the extracted file tree and check for secrets and private reports.

**Evidence**  
Record version, SHA-256, test summary, dependency notices and archive inspection. Rebuild after any source or README fix.

**After** [T52](#t52-review-every-screen-and-instruction)  
**Flow** [F01](flows.md#f01-install-the-shop) [F17](flows.md#f17-rehearse-the-release) · **Rules** [R02](rules.md#r02-configuration-and-secrets) [R19](rules.md#r19-operations-and-privacy) [R20](rules.md#r20-installation-integrity) [R22](rules.md#r22-submission-integrity)  
**Requirements** [P01](prd.md#p01-installation-and-sample-business) [P10](prd.md#p10-access-and-operational-safety) [P11](prd.md#p11-reliability-and-release) · **Checks** [V13](tests.md#v13-authentication-and-privacy) [V16](tests.md#v16-release-rehearsal)

### T54 Verify the exact release from scratch

- [ ] Install from the archived README on a clean environment. Time the first answer and repeat the real visitor, owner, independent page, new content and human reply journeys. Verify restart and uninstall on disposable data.

**Evidence**  
Save a sub-15-minute cold result and ten compliant reply measurements, or mark the release blocked. Correct failures, rebuild and repeat on the final hash.

**After** [T53](#t53-build-the-versioned-archive)  
**Flow** [F01](flows.md#f01-install-the-shop) [F02](flows.md#f02-open-an-embedded-widget) [F03](flows.md#f03-ask-a-supported-question) [F05](flows.md#f05-handle-a-missing-answer) [F07](flows.md#f07-reply-and-finish-a-conversation) [F09](flows.md#f09-locate-a-conversation) [F10](flows.md#f10-add-an-faq-or-text-article) [F11](flows.md#f11-upload-a-pdf) [F14](flows.md#f14-authorize-another-website) [F15](flows.md#f15-understand-spend-and-close-a-gap) [F17](flows.md#f17-rehearse-the-release) · **Rules** [R04](rules.md#r04-website-admission) [R08](rules.md#r08-retrieval-boundary) [R10](rules.md#r10-supported-answers-only) [R13](rules.md#r13-conversation-control) [R15](rules.md#r15-delivery-and-recovery) [R16](rules.md#r16-honest-analytics) [R20](rules.md#r20-installation-integrity) [R22](rules.md#r22-submission-integrity)  
**Requirements** [P01](prd.md#p01-installation-and-sample-business) [P02](prd.md#p02-embed-on-an-existing-website) [P03](prd.md#p03-live-answers-and-recovery) [P04](prd.md#p04-knowledge-that-owners-can-change) [P05](prd.md#p05-grounding-and-gaps) [P06](prd.md#p06-human-support) [P07](prd.md#p07-transcript-console) [P08](prd.md#p08-owner-settings) [P09](prd.md#p09-usage-and-cost) [P11](prd.md#p11-reliability-and-release) · **Checks** [V01](tests.md#v01-installation-and-seed) [V03](tests.md#v03-streaming-from-provider-to-widget) [V05](tests.md#v05-knowledge-changes-and-local-retrieval) [V06](tests.md#v06-pdf-ingestion) [V07](tests.md#v07-gaps-and-handover-intent) [V09](tests.md#v09-transfer-and-latency) [V16](tests.md#v16-release-rehearsal)

### T55 Prepare the reviewer summary

- [ ] Write a concise reviewer summary using measured results, release version, limitations and a candidate-confirmed sharing link. Check candidate-owned submission materials against the portal.

**Evidence**  
Save `docs/reports/final-summary.md` from the template. Mark missing link or evidence pending. Never claim an upload or submission that did not happen.

**After** [T54](#t54-verify-the-exact-release-from-scratch) · [Summary template](reports/final-summary-template.md) · Draft even if verification is blocked.  
**Flow** [F17](flows.md#f17-rehearse-the-release) [F19](flows.md#f19-prepare-the-reviewer-handoff) · **Rules** [R20](rules.md#r20-installation-integrity) [R21](rules.md#r21-daily-reporting) [R22](rules.md#r22-submission-integrity)  
**Requirements** [P11](prd.md#p11-reliability-and-release) [P12](prd.md#p12-evidence-and-reporting) · **Checks** [V16](tests.md#v16-release-rehearsal) [V17](tests.md#v17-daily-records-and-final-handoff)

### T56 Write the Friday report and close the week

- [ ] Reconcile all five reports with the actual record. Write Friday’s fields, state any open issues and use the real post-project next step. Preserve a distinct reviewer summary even if the release is blocked.

**Evidence**  
Create `docs/reports/2026-12-18.md`, update progress and present the draft and summary for candidate review. Leave submission to the candidate.

[Closeout procedure](reports/README.md) · Always run, including blocked days.  
**Flow** [F18](flows.md#f18-close-a-working-day) [F19](flows.md#f19-prepare-the-reviewer-handoff) · **Rules** [R21](rules.md#r21-daily-reporting) [R22](rules.md#r22-submission-integrity)  
**Requirements** [P12](prd.md#p12-evidence-and-reporting) · **Checks** [V17](tests.md#v17-daily-records-and-final-handoff)
