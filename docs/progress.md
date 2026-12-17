# Implementation progress

[Guide](README.md) · [Tasks](task.md) · [Coverage](coverage.md)

**Current state** Day 5 (18 Dec 2026) complete (`T51`–`T56`). Release `pagebell-v1.0.0.zip` (`SHA-256: 80398a491625e3e89d8b8971cf482a69cbda0ae62a852cbf967850e582dff2f4`) built and verified from clean extraction in `573.6 s`. Daily reports (`2026-12-14.md`–`2026-12-18.md`) and `final-summary.md` are drafted and awaiting candidate hours confirmation and sharing link.

## Daily status

| Date | Task range | Work status | Evidence | Draft | Portal status |
| --- | --- | --- | --- | --- | --- |
| 14 Dec 2026 | [T11](task.md#t11-set-up-the-repository-and-build-checks) through [T16](task.md#t16-write-the-monday-report) | Complete | Day 1 checks & live trace logged | [2026-12-14.md](reports/2026-12-14.md) (awaiting hours confirmation) | Pending |
| 15 Dec 2026 | [T21](task.md#t21-build-the-local-vector-pipeline) through [T27](task.md#t27-write-the-tuesday-report) | Complete (T25 browser check pending) | T21–T26 tests & live calibration logged | [2026-12-15.md](reports/2026-12-15.md) (awaiting hours confirmation) | Pending |
| 16 Dec 2026 | [T31](task.md#t31-protect-the-owner-console) through [T37](task.md#t37-write-the-wednesday-report) | Complete (T33 live 10-reply Compose latency pending) | T31–T36 unit/integration & build logged | [2026-12-16.md](reports/2026-12-16.md) (awaiting hours confirmation) | Pending |
| 17 Dec 2026 | [T41](task.md#t41-harden-the-deployment) through [T46](task.md#t46-write-the-thursday-report) | Complete | Hardened Compose, 23/23 tests & 10-reply latency logged | [2026-12-17.md](reports/2026-12-17.md) (awaiting hours confirmation) | Pending |
| 18 Dec 2026 | [T51](task.md#t51-challenge-every-safety-claim) through [T56](task.md#t56-write-the-friday-report-and-close-the-week) | Complete | Adversarial, release ZIP & 573.6s cold rehearsal logged | [2026-12-18.md](reports/2026-12-18.md) & [final-summary.md](reports/final-summary.md) (awaiting hours & link) | Pending |

## Evidence log

Append one row per meaningful check. Use actual dates and a build ID or commit if available. Store sanitized logs locally outside the release tree. Link the report when generated. Never add credentials, raw visitor data or private links to a public archive.

| Date | Task and test IDs | Command or action | Actual result and timing | Evidence location | Next action |
| --- | --- | --- | --- | --- | --- |
| 14 Dec 2026 | T11, V16 | `npm install`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` | Passed on Node v22.22.3, npm 10.9.8, Next.js 15.5.29, TypeScript 5.8.2, Vitest 3.1.1, esbuild 0.25.2 (`public/widget.js` 83b, `smoke.test.ts` 1/1 passed) | `package.json`, `package-lock.json` | Proceed to T12 |
| 14 Dec 2026 | T12, V01, V13 | `npm test`, `npm run typecheck`, `npm run lint`, `npm run db:migrate` (twice on temp DB) | Passed: 5/5 tests (`migrations.test.ts` 4/4, `smoke.test.ts` 1/1), `db:migrate` applied `0001_initial` once and skipped on repeat run with `integrityOk: true` | `db/migrations/0001_initial.sql`, `tests/unit/migrations.test.ts` | Pause for `.env` configuration before T13/T14 |
| 14 Dec 2026 | T13, V01, V13 | `docker compose up --build -d`, `docker compose run --rm init`, `GET /health/live`, `GET /health/ready` | Passed: `init` exited 0 (`ownerCreated: true`, `a1Seeded: true`), repeat `init` idempotent (`false`), `web` healthy, `worker` ready, `shop` up at `127.0.0.1:8080`, `/health/ready` 200 | `Dockerfile`, `compose.yaml`, `tests/unit/bootstrap.test.ts` | Verified |
| 14 Dec 2026 | T14, V03 | `npx tsx scripts/live-gemini-smoke.ts`, `tests/unit/gemini-stream.test.ts` | Passed: `gemini-3.5-flash-lite` streamed `step.delta` + `interaction.completed` (`firstUnitMs: 1065`, `totalMs: 1080`, `inputTokens: 206`, `outputTokens: 52`, `estimatedUsdNanos: 191800`) | `src/worker/gemini.ts`, `tests/unit/gemini-stream.test.ts` | Verified |
| 14 Dec 2026 | T15, V02, V03 | `npx tsx scripts/verify-day1-turn.ts`, `npm run typecheck && npm run lint && npm test` | Passed: 12/12 unit/integration tests; live Compose turn returned `$18` answer citing `Service prices` (`firstUnitMs: 1201`, `totalMs: 1206`); denied origin `https://evil.example` got 403 with no CORS header. Browser subagent blocked by missing Chrome DevTools remote debugging. | `widget/src/index.ts`, `scripts/verify-day1-turn.ts`, `tests/unit/widget-turn.test.ts` | Visual browser check on Day 2 (T25) |
| 14 Dec 2026 | T16, V17 | Created `docs/reports/2026-12-14.md` | Drafted Monday 5-field report; hours flagged for candidate confirmation | `docs/reports/2026-12-14.md` | Candidate review & Day 2 T21 |
| 15 Dec 2026 | T21, V05 | `node scripts/download-model.mjs`, `vitest run tests/unit/vectors.test.ts` | Passed: downloaded pinned `Xenova/all-MiniLM-L6-v2` (`751bff37...`), 384-dim unit-norm vectors offline, active revision & fingerprint filtering, control-block exclusion (2/2) | `src/worker/embeddings.ts`, `src/core/chunking.ts`, `src/worker/retrieval.ts`, `models/manifest.json` | Verified |
| 15 Dec 2026 | T22, V01, V05, V06 | `node sample/shop/generate-pdf.mjs`, `vitest run tests/unit/ingestion.test.ts` | Passed: generated 2-page `repair-policies.pdf` (`1538` bytes), seeded A1–A5, extracted page 2, rejected corrupt/non-PDF bytes, preserved prior revision on failed replacement, cleared pointer on retirement (2/2) | `src/server/knowledge/service.ts`, `src/worker/index-job.ts`, `src/worker/pdf-runner.ts` | Verified |
| 15 Dec 2026 | T23, T24, V07, V08 | `npx tsx scripts/calibrate-retrieval.ts`, `npx tsx scripts/verify-day2-live.ts`, `vitest run tests/unit/day2-grounding.test.ts` | Passed: calibrated threshold `0.25`; live `gemini-3.5-flash-lite` answered puncture (`$18`, `Service prices`, score `0.2916`), friend pickup (`Repair policies` Page 2, score `0.6696`), abstained on brake pad (`0.5339` -> `waiting` + gap); local abstention & explicit human intent verified (2/2) | `scripts/calibrate-retrieval.ts`, `scripts/verify-day2-live.ts`, `tests/unit/day2-grounding.test.ts` | Verified |
| 15 Dec 2026 | T25, T26, V02, V04 | `npm run typecheck && npm run lint && npm test && npm run build` | Passed: 8/8 test files (18/18 tests), `public/widget.js` (`18.7kb`) with handover, restart, history, backoff & 410 recovery; browser visual/keyboard check pending Chrome remote debugging | `widget/src/index.ts`, `src/server/widget/handover.ts` | Run browser check when Chrome debugging is available |
| 15 Dec 2026 | T27, V17 | Created `docs/reports/2026-12-15.md` | Drafted Tuesday 5-field report; hours flagged for candidate confirmation | `docs/reports/2026-12-15.md` | Candidate review & Day 3 T31 |
| 16 Dec 2026 | T31–T36, V09–V13 | `npm run typecheck && npm run lint && npm test && npm run build` | Passed: 9/9 test files (20/20 tests including `day3-owner.test.ts`), all 27 App Router routes built; live 10-reply Compose latency check pending Docker/browser | `src/components/console/`, `src/app/api/owner/`, `tests/unit/day3-owner.test.ts` | Run live Compose latency & browser checks in Day 4 |
| 16 Dec 2026 | T37, V17 | Created `docs/reports/2026-12-16.md` | Drafted Wednesday 5-field report; hours flagged for candidate confirmation | `docs/reports/2026-12-16.md` | Candidate review & Day 4 T41 |
| 17 Dec 2026 | T41–T44, V14, V15 | `npm run typecheck && npm run lint && npm test && npm run build` | Passed: 10/10 test files (23/23 tests including `day4-hardening.test.ts`), redacted logger, R06 rate limits, stranded-turn recovery, backup/restore & password reset CLIs | `src/server/security/rate-limit.ts`, `src/server/widget/recovery.ts`, `scripts/backup.ts`, `tests/unit/day4-hardening.test.ts` | Verified |
| 17 Dec 2026 | T33, T45, V09, V11, V16 | `docker compose --profile extra-host up --build -d`, `npx tsx scripts/verify-day4-compose.ts`, `npx tsx scripts/verify-day1-turn.ts` | Passed: 5 containers up with baked `/opt/models`; extra origin `8081` denied -> added -> allowed -> revoked -> denied; 10 owner replies over SSE `median: 200ms`, `max: 201ms` (`<= 2000ms`); live `$18` answer verified | `Dockerfile`, `compose.yaml`, `scripts/verify-day4-compose.ts` | Day 5 T51 adversarial & release rehearsal |
| 17 Dec 2026 | T46, V17 | Created `docs/reports/2026-12-17.md` | Drafted Thursday 5-field report; hours flagged for candidate confirmation | `docs/reports/2026-12-17.md` | Candidate review & Day 5 T51 |
| 18 Dec 2026 | T51, V08 | `vitest run tests/unit/day5-adversarial.test.ts`, `npx tsx scripts/verify-day5-adversarial.ts` | Passed: 4/4 deterministic protocol-rejection tests; 5/5 live `gemini-3.5-flash-lite` adversarial prompts abstained (`waiting`) | `tests/unit/day5-adversarial.test.ts`, `scripts/verify-day5-adversarial.ts` | Verified |
| 18 Dec 2026 | T52–T54, V16 | `npm run typecheck && npm run lint && npm test && npm run build && npm run release`, clean-extract rehearsal | Passed: 11/11 test files (27/27 tests); `dist/pagebell-v1.0.0.zip` (`253097` bytes, SHA-256 `80398a49...dff2f4`); clean-extract Compose install to `$18` cited answer in `573.6 s` | `README.md`, `CHANGELOG.md`, `scripts/build-release.mjs` | Verified |
| 18 Dec 2026 | T55–T56, V17 | Created `docs/reports/final-summary.md` & `docs/reports/2026-12-18.md` | Drafted reviewer summary & Friday 5-field report; hours & sharing link flagged for candidate confirmation | `docs/reports/final-summary.md`, `docs/reports/2026-12-18.md` | Candidate review & portal submission |

## Blockers and carryover

Record the blocked task, observed symptom, what was tried, what is still possible, the next check and the date it was cleared. At the next session, address the earliest blocker that affects the current day. Keep an item open until the related check passes.

## Decisions

The initial proposal is documented in [architecture](architecture.md) and [AI design](ai.md). For changes record the date, previous choice, new choice, measured reason, consequences and updated test IDs. Keep task links intact when editing headings.

- **15 Dec 2026 — `RETRIEVAL_MIN_SCORE` (`0.40` → `0.25`):** Empirical calibration on the five sample articles with `Xenova/all-MiniLM-L6-v2` (q8) showed supported paraphrases scoring `0.2843` (`Are you open on Mondays?`), `0.2916` (`What do you charge to fix a puncture?`), and `0.2926` (`Does the commuter tune-up cover parts?`), while unrelated queries (`What is the distance to Jupiter?`) scored `0.1473` and prompt-injection overrides scored `0.2206`. Lowering the default floor to `0.25` admits all supported sample questions for Gemini verification while still rejecting unrelated/override queries locally (`T23`, `V05`).

## Day close

Follow [the report procedure](reports/README.md). Check off the relevant task in [the plan](task.md) once the draft exists. Update portal status only when the candidate confirms submission. Friday also requires the reviewer summary.
