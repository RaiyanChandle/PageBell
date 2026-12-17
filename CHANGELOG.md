# Changelog

## v1.0.0 — 2026-12-18

### Added
- **Embeddable Shadow DOM widget (`public/widget.js`)**: Isolated launcher and modal dialog with mobile full-screen layout, keyboard navigation, polite live-region announcements, source excerpt expansion, `"Talk to a person"` handover, `"Start new chat"` restart, older-message pagination, and SSE reconnect with exponential backoff and `410` snapshot recovery.
- **Grounded AI pipeline (`gemini-3.5-flash-lite`)**: Local CPU semantic retrieval using pinned `Xenova/all-MiniLM-L6-v2` (`q8`) embeddings, WordPiece-bounded chunking, incremental JSON unit validation, immutable citation snapshots (including PDF page numbers), honest abstentions, and nanodollar token/cost accounting.
- **Knowledge ingestion**: FAQ, pasted text, and isolated-subprocess PDF extraction (`pdfjs-dist`) with atomic revision replacement, failure preservation, and retirement, plus the five-article Alder Bicycle Works sample seed (`repair-policies.pdf`).
- **Owner console**: Argon2id sign-in with IP/account throttling, CSRF and same-origin protection, 30m idle / 12h absolute sessions, FTS5 searchable inbox with live SSE updates, bidirectional human handover, knowledge management, appearance & allowed-origin settings with live preview, and usage/unanswered-gap reporting.
- **Operations & packaging**: Multi-stage non-root Docker image with baked offline MiniLM assets, Docker Compose stack (`init`, `web`, `worker`, `shop`, optional `extra-host`), `R06` rolling rate limits, stranded-turn recovery, redacted structured logging, and SQLite backup/restore/password-reset CLIs.
