# PageBell

Self-hosted, embeddable AI customer support platform for one small business.

> **Status:** Under active development (v1.0.0 target). Full Docker Compose installation, troubleshooting, backup, and release instructions will be completed across the build.

## Stack

- **Web & Console:** Next.js App Router, React, strict TypeScript, Tailwind CSS (Node.js runtime)
- **Widget:** Vanilla TypeScript bundled with esbuild (`public/widget.js`) using Shadow DOM isolation
- **Storage:** SQLite (`better-sqlite3`, WAL mode, FTS5)
- **Embeddings:** Local MiniLM via Transformers.js (offline CPU)
- **Generation:** Google Gemini API (`gemini-3.5-flash-lite`) via server-side Interactions API

## Local development

1. Copy `.env.example` to `.env` and fill in `OWNER_EMAIL`, `OWNER_PASSWORD`, `APP_SECRET`, and `GEMINI_API_KEY`.
2. Install dependencies:
   ```sh
   npm ci
   ```
3. Run quality checks:
   ```sh
   npm run typecheck
   npm run lint
   npm test
   npm run build
   ```
