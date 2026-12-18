# PageBell

**Version 1.0.0 · Self-hosted, embeddable AI customer support for one small business**

PageBell runs an owner console, SQLite database, local embedding search (`Xenova/all-MiniLM-L6-v2`), and Shadow DOM chat widget on your own host, while sending only the current visitor question and relevant published excerpts to Google Gemini (`gemini-3.5-flash-lite`) for grounded, cited answers.

## Prerequisites & Resource Requirements

- **Tested runtime:** Docker Engine `29.8.0` and Docker Compose `v5.5.1` (Docker Desktop on Windows or Docker Engine + Compose plugin on Linux/macOS).
- **Disk & memory:** ~2.5 GB free disk space for Docker images, dependencies, and baked model assets; at least 2 GB RAM recommended.
- **Local ports:** `127.0.0.1:3000` (owner console, widget script, and API), `127.0.0.1:8080` (sample storefront), and optional `127.0.0.1:8081` (extra test host).
- **Gemini API access:** Outbound HTTPS access to `https://generativelanguage.googleapis.com/v1beta` and a Google AI Studio API key from https://aistudio.google.com/apikey. Standard Gemini API usage incurs token charges on your Google account; review the [Gemini API Terms](https://ai.google.dev/gemini-api/terms) before production use.

---

## Quick Start (Docker Compose)

### 1. Extract and configure `.env`

Extract `pagebell-v1.0.0.zip` and enter `pagebell-v1.0.0/`. Copy `.env.example` to `.env`:

**PowerShell:**
```powershell
Copy-Item .env.example .env
```

**POSIX (Linux/macOS):**
```sh
cp .env.example .env
```

Generate a 32-byte `APP_SECRET` without requiring a local Node.js installation:
```sh
docker run --rm node:22-bookworm-slim node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Edit `.env` and fill in:
- `OWNER_EMAIL`: Your owner console sign-in email.
- `OWNER_PASSWORD`: 14–128 characters (wrap in single quotes `'...'` if it contains `$` or special shell characters).
- `APP_SECRET`: The 64-character hex string generated above.
- `GEMINI_API_KEY`: Your API key from https://aistudio.google.com/apikey.
- Keep `SEED_SAMPLE=true` and `RETRIEVAL_MIN_SCORE=0.25` for the sample Alder Bicycle Works shop. (Set `SEED_SAMPLE=false` on a fresh volume for an empty production business.)

### 2. Validate and start the stack

```sh
docker compose config --quiet
docker compose up --build -d
docker compose ps -a
```

Expected container states:
- `init`: `Exited (0)` (runs migrations, provisions the owner once, and indexes the 5 sample articles including `repair-policies.pdf`). Any non-zero exit indicates a configuration or migration error.
- `web`: `Up (healthy)` on `http://localhost:3000`.
- `worker`: `Up` (keeps the local MiniLM model warm, polls `answer` and `index` jobs).
- `shop`: `Up` on `http://127.0.0.1:8080`.

Verify readiness and inspect recent logs (without printing `.env`):
```sh
curl http://localhost:3000/health/live
curl http://localhost:3000/health/ready
docker compose logs --tail=50 init web worker
```

### 3. Test the shop widget and owner console

1. Open **`http://127.0.0.1:8080`** (Alder Bicycle Works) in your browser and open **Chat**:
   - Ask **`What do you charge to fix a puncture?`** → returns `$18` citing **Service prices**.
   - Ask **`Can a friend pick up my repaired bike?`** → returns the blue claim ticket policy citing **Repair policies · Page 2**.
   - Ask **`How much does a replacement brake pad cost?`** → abstains honestly, offers **Talk to a person**, and places the conversation in **Waiting**.
2. Open **`http://localhost:3000`** in a separate tab/browser and sign in with `OWNER_EMAIL` and `OWNER_PASSWORD`:
   - **Inbox:** View Waiting threads, search transcripts, click **Take over**, send a human reply (delivered to the visitor within 2 seconds), **Return to AI**, or **Close conversation**.
   - **Knowledge:** Create or replace **FAQs**, **pasted text**, or **searchable PDFs** (max 10 MiB, 50 pages, 100,000 characters), inspect extracted pages, or retire articles.
   - **Usage:** Filter by local calendar date, inspect sender counts, token breakdown, estimated USD cost, and resolve/reopen unanswered gaps.
   - **Settings:** Customize business name, greeting, brand color (with 4.5:1 contrast check), corner, timezone, and exact allowed website origins, and copy the embed tag.

---

## Embedding on Another Website & CSP

Paste the single tag from **Settings** before `</body>` on any authorized origin:
```html
<script defer src="http://localhost:3000/widget.js" data-site="alder"></script>
```

To test a second origin (`http://127.0.0.1:8081`) locally:
1. Start the optional test host: `docker compose --profile extra-host up -d extra-host`
2. Open `http://127.0.0.1:8081` — no launcher appears until you add `http://127.0.0.1:8081` in **Settings** and save.
3. Removing the origin in **Settings** revokes active visitor sessions and stops the launcher on reload.

If the host website uses a Content Security Policy (CSP), allow your PageBell app origin in `script-src` and `connect-src`.

### Embedding on a local website in another folder
1. **Serve the folder over HTTP** (do not open the `.html` file via `file://`, because browsers send `Origin: null` which PageBell rejects):
   ```sh
   python -m http.server 8090
   ```
   *(or `npx http-server -p 8090`)*
2. In the PageBell Owner Console (**Settings → Allowed website origins**), add `http://localhost:8090` (or `http://127.0.0.1:8090` matching your browser URL) and click **Save settings**.
3. Paste the `<script defer src="http://localhost:3000/widget.js" data-site="alder"></script>` tag before `</body>` in your HTML file and open `http://localhost:8090`.

---

## Operations, Backups & Maintenance

### Backup & restore (consistent WAL-safe SQLite backup)
```sh
docker compose exec web npx tsx scripts/backup.ts /data/backup.sqlite
docker compose cp web:/data/backup.sqlite ./pagebell-backup.sqlite
```
To restore onto a volume:
```sh
docker compose cp ./pagebell-backup.sqlite web:/data/restore.sqlite
docker compose exec web npx tsx scripts/restore.ts /data/restore.sqlite
```

### Credential rotation
- **Owner password:** Changing `OWNER_PASSWORD` in `.env` does not overwrite an existing owner account. Reset it privately and revoke active sessions via:
  ```sh
  docker compose exec -it web npx tsx scripts/reset-password.ts owner@example.com
  ```
- **Gemini API key:** Update `GEMINI_API_KEY` in `.env` and recreate the worker: `docker compose up -d worker`.
- **App secret:** Rotating `APP_SECRET` invalidates existing owner sessions and resets rate-limit buckets.

### Production deployment checklist
- Bind local Compose ports to loopback during review; in production, terminate TLS in front of `web` (`APP_ORIGIN=https://...`), disable proxy buffering (`proxy_buffering off;` / `X-Accel-Buffering: no`) with long read timeouts for SSE, and restrict volume permissions.
- Disclose to visitors that questions and selected excerpts are processed by Google Gemini and transcripts persist locally until removed.

### Shutdown & uninstall
1. Remove the `<script>` tag from host websites.
2. Stop containers while preserving data: `docker compose down`
3. **Destructive removal (deletes all transcripts, articles, and settings):** Back up first, then run:
   ```sh
   docker compose down --volumes
   ```
   Remove `.env` locally and revoke unused Gemini API keys in Google AI Studio.

---

## Troubleshooting

| Symptom | First checks and remedy |
| --- | --- |
| No launcher on page | Verify exact origin (`scheme://host:port`) in **Settings**, `APP_ORIGIN` in `widget.js` tag, CSP `script-src`/`connect-src`, and `/health/live`. Never use wildcards. |
| Owner cannot sign in | Check `docker compose logs init` for `bootstrap.complete`, confirm `APP_ORIGIN` matches the browser URL, or run `scripts/reset-password.ts`. |
| No relevant answers | Check `/health/ready` (`workerFresh: true`), confirm articles show `Published` in **Knowledge**, and verify `RETRIEVAL_MIN_SCORE=0.25`. |
| PDF rejected | Ensure the PDF is unencrypted, selectable text (not scanned images), ≤ 10 MiB, ≤ 50 pages, and ≤ 100,000 characters. |
| Stream arrives all at once | Disable reverse-proxy response buffering/compression for `/api/widget/*/events` and `/api/owner/events`. |
| Model unavailable | Check `GET /api/owner/status`, verify `GEMINI_API_KEY` and quota in `worker` logs (`docker compose logs worker`); human handover mode remains usable during provider outages. |

---

## Developer Toolchain (Non-Docker)

```sh
npm ci
npm run typecheck
npm run lint
npm test
npm run build
npm run release
```
