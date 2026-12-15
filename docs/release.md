# Installation and release contract

[Guide](README.md) · [Tasks](task.md) · [Coverage](coverage.md) · [Progress](progress.md)

This is a build specification. The commands here define what the finished repository must support. Create the actual root `README.md` and `CHANGELOG.md` during implementation. A reviewer should never need to read this planning pack to install the finished product.

## Configuration

Commit a commented `.env.example` with empty secret values. Include `.env`, keys, runtime data, private reports and test artifacts in Git and Docker exclusions. Validate settings per service. Never copy the environment file into an image. Pass only required variables to each service. Do not put credentials into Compose build arguments. Keep bootstrap credentials with init and Gemini access with the worker.

| Variable | Local example or rule |
| --- | --- |
| `APP_ORIGIN` | `http://localhost:3000` for the console, public script and API. Use a public HTTPS origin in production. |
| `SAMPLE_ORIGIN` | `http://127.0.0.1:8080` for the shop. Use a different hostname from the console so host cookies stay separate. Seed as the only sample origin. |
| `SEED_SAMPLE` | `true` on first local install. With false, initialize an empty business with a unique key and no allowed origins. Default to false for a real deployment. |
| `SITE_TIMEZONE` | `America/Los_Angeles` for the sample. Change in owner settings. Project report dates use Asia/Kolkata independently. |
| `OWNER_EMAIL`, `OWNER_PASSWORD` | User-supplied bootstrap credentials. No default password. Only used for initial creation or an explicit local reset command. |
| `APP_SECRET` | Unique random value with at least 32 bytes of entropy, required. Provide a Docker-based generation command in the product README. |
| `GEMINI_API_KEY` | The operator's own project key. Validate presence and explain how to check access. No live secret in examples. |
| `GEMINI_BASE_URL` | `https://generativelanguage.googleapis.com/v1beta`. The worker appends `/interactions` once. |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite`. See [provider setup](ai.md#provider-setup). |
| `USD_INPUT_PER_M`, `USD_CACHED_PER_M`, `USD_OUTPUT_PER_M` | Initial standard text estimates of 0.30, 0.03 and 2.50. Validate decimal amounts, recheck rates and store the rate date. |
| `PRICE_AS_OF` | Operator-verified ISO date of the rates. Include the verified date in the release example. |
| `DB_PATH`, `MODEL_DIR` | `/data/pagebell.sqlite` on a named volume, `/opt/models` read-only in the image. |
| `RETRIEVAL_MIN_SCORE` | Start at 0.40 and ship the measured value with calibration evidence. |
| `LOG_LEVEL` | `info` by default. All levels must redact sensitive fields. |

## README acceptance checklist

The root README must stand on its own. Write it for someone who has never run this repository. Include supported Docker and Compose versions tested, measured disk and memory needs, local ports, network access, model account prerequisites, cost warning and platform-specific setup. Explain where to obtain a [Gemini API key](https://aistudio.google.com/apikey) without asking anyone to share it with the agent.

1. Extract the final release and enter its root. Show a short PowerShell and a POSIX example for copying `.env.example` to `.env`. Provide the exact tested command for generating the application secret without requiring a host Node installation. Tell the operator which values to fill and how to quote special characters safely.
2. Support `docker compose config --quiet`, then `docker compose up --build -d` and `docker compose ps -a`. Distinguish a successfully exited init service from a crash. Show expected startup output, readiness URL, status checks and where to find failures. Supply verified commands for reading logs without dumping configuration.
3. Open `http://localhost:3000`, sign in with the configured owner, and visit `http://127.0.0.1:8080`. Ask the [sample questions](sample-data.md#questions-and-expected-results), open a citation and verify a gap and a live reply. Confirm real model usage. A static sample page may retain its original shop copy after knowledge edits. Explain that a website owner maintains their own page separately.
4. Add a new origin, copy the exact script and test approved and denied pages. Provide a reproducible additional host using an optional static Compose profile or included test utility. Serve over HTTP locally. A file opened directly from disk has no allowed origin. Explain the [CSP and tag details](api.md#embed).
5. Show FAQ and text creation, PDF constraints, replacing a revision, transcript search, human control, appearance settings, usage and resolving gaps. Include how to start empty for a real business on a fresh volume. Do not mix sample content into production.
6. Explain binding local ports only to loopback for review. For deployment use HTTPS, proxy settings for unbuffered streams and long read timeouts, trusted forwarding configuration, secure cookies, explicit website origins, volume access controls and backups. Document the operator's retention responsibility, external processing and [known limitations](ai.md#residual-limits).
7. Document credential rotation. Implement an operator-only CLI for resetting the owner password through a private input prompt and invalidating sessions. A changed bootstrap password must not silently reset an existing account. Replace a Gemini key in the worker environment and recreate the worker. Document the effect of rotating the application secret.
8. Test `docker compose down` followed by startup preserving data. Supply tested instructions for consistent SQLite backups, restore to a new volume, migrations and recovery from a failed upgrade. Use a SQLite backup operation or back up a fully stopped volume including WAL files. Never copy only a live main database file.
9. Explain that uninstalling starts with removing the tag. Stop the stack, explain what remains, then clearly mark `docker compose down --volumes` as destructive to this project's persistent data. Instruct the operator to back up first, remove local secrets when appropriate and revoke unused API keys. Never test destruction against the candidate's working database.

## Troubleshooting the operator must be able to perform

| Symptom | First checks and expected remedy |
| --- | --- |
| No launcher | Check the exact scheme, host and port, public script origin, CSP, bootstrap status and mixed content. Never suggest a wildcard. |
| Owner cannot sign in | Verify bootstrap completion, correct origin and cookie mode. Use the documented credential reset when required. |
| No relevant answers | Check published status, model fingerprint, worker heartbeat, site scope and threshold results. Run a known sample question. |
| PDF rejected | Explain size, page and encryption restrictions. Suggest searchable PDF export or pasting text. |
| Stream appears all at once | Inspect SSE delivery and buffering with multiple answer blocks. Short answers can arrive in one event. |
| Model unavailable | Inspect redacted category and request ID, environment, account access, quota and connectivity. Continue in human mode. |
| Locked database or failed migration | Check disk space, permissions, single-host volume and migration version. Restore a tested backup before attempting rollback. |

## Verification and packaging

Build repository commands for `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:e2e`, `npm run test:live`, `npm run build` and `npm run release`. Keep ordinary tests deterministic and offline after dependency and model setup. Gate the real-key command behind an explicit opt-in. Document the toolchain for developers separately from the Docker-only install.

Produce `pagebell-v1.0.0.zip` with one `pagebell-v1.0.0/` root and a SHA-256 checksum beside the ZIP. Match the version in package metadata and CHANGELOG. Include buildable source, scripts, tests, manifests, lockfiles, migrations, sample data, model acquisition manifest and licenses, Compose files, README, environment example and relevant technical documentation. Use an allowlist. Exclude .git, secrets, local databases, node_modules, generated caches, private reports and submission evidence. If including the planning pack, export a sanitized blank progress record and template-only reports directory so reference links work without sharing personal notes. Otherwise ship self-contained public technical documentation. Check internal links in the actual archive.

On a clean host with no project state, cached project images or preloaded model, use only the archive README. Start timing at extraction with Docker running and a valid key available. Include configuration, pull, build, model download, indexing, login and first live cited answer. Record hardware, operating system, network conditions, versions, elapsed time, any undocumented fixes and release hash. Then run the remaining tests in [V16](tests.md#v16-release-rehearsal). If install takes 15 minutes or longer, reduce download/build work or provide a verified prebuilt option, rebuild and retest. A second run on warm caches is a different measurement.

Before external sharing, check that the README and CHANGELOG describe the shipped build, test results are accurate and all files are safe to distribute. Follow [R20](rules.md#r20-installation-integrity), [R22](rules.md#r22-submission-integrity) and the [Day 5 handoff](reports/README.md#day-5).
