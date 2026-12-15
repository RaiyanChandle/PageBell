# PageBell master implementation prompt

Act as a senior full-stack engineer, AI engineer, product designer and QA engineer. Build PageBell, a production-quality, self-hosted AI customer support platform for a small business.

This is a five-day practical assessment for a Full-Stack AI Products Intern position at Cehpoint. Reviewers will independently install, use and inspect the product. I need to understand and defend its architecture, implementation and tradeoffs in a technical interview.

## 1. Mandatory pause for environment variables

**Whenever a step requires an environment variable that is missing, empty, invalid, still a placeholder or needs a value from me, tell me and stop. Wait for my explicit confirmation before continuing any work.**

This rule applies on all five days, including resumed sessions. It overrides any instruction in AGENTS.md, the project documentation or this prompt to keep working, use fixtures, skip a blocked step or close the day automatically.

- Before running a step that depends on configuration, check which variables it needs. Check presence and validity without printing values. Do not ask me again for variables already configured correctly.
- If I need to configure anything, list together all variables required for the current step. For each, give its exact name, why it is needed, where to obtain or generate it, the expected format and the exact file or environment where I should set it.
- Direct me to enter secrets locally in the ignored project-root `.env` file or the approved secret store. Never ask me to paste credentials into chat. Do not print them, commit them, copy them into `.env.example` or include them in logs, screenshots or reports.
- End your response with “I’ve paused here. Please set the listed variables locally and reply ‘ready’ when I can continue.”
- While waiting, do not edit files, run commands, start another task, substitute dummy credentials, switch models, use mocks to bypass the pause or mark the task complete. Do not interpret silence or elapsed time as confirmation.
- After I confirm, validate the configuration without revealing values. If anything is still missing or invalid, tell me what remains and wait again. Otherwise resume from the exact step where you paused.

For example, if `GEMINI_API_KEY` is missing, explain that it is required for a real Gemini request, point me to https://aistudio.google.com/apikey and tell me to set it in the project-root `.env` file. Then stop and wait. Do not request the key itself.

## 2. Read the project documentation

Before writing code, read the following files.

- AGENTS.md
- docs/README.md
- docs/prd.md
- docs/task.md
- docs/flows.md
- docs/rules.md
- docs/schema.md
- docs/architecture.md
- docs/api.md
- docs/ai.md
- docs/ux.md
- docs/tests.md
- docs/coverage.md
- docs/sample-data.md
- docs/release.md
- docs/progress.md
- docs/reports/README.md
- docs/reports/template.md
- docs/reports/final-summary-template.md

Trace the relationships between requirements, flows, tasks, rules, schema and tests. Inspect the workspace and preserve existing work. Identify contradictions, missing dependencies and technical risks. Make routine engineering decisions independently and record important decisions in docs/progress.md. Preserve the scope and acceptance criteria.

## 3. Technology stack

Follow the documented architecture.

- Next.js App Router, React, strict TypeScript and Tailwind CSS
- Node.js and SQLite
- Local embeddings using Transformers.js
- Gemini API with the exact model ID `gemini-3.5-flash-lite`
- A vanilla TypeScript widget with Shadow DOM isolation
- Server-Sent Events for streaming and live updates
- Docker and Docker Compose

Use validated server-side environment configuration for model settings, endpoints and credentials. Follow section 1 whenever configuration requires my input. Check official documentation for external APIs and libraries. Use compatible stable versions and commit the dependency lockfile. Never silently substitute another model.

## 4. Engineering quality

Implement working end-to-end features. Do not ship dummy implementations, fake AI responses, simulated streaming, hardcoded answers, invented analytics, inactive buttons or unfinished screens. Keep sample content in the real ingestion pipeline.

Separate business logic from UI components. Keep the code easy to explain. Use migrations, transactions, runtime validation, structured logging, explicit error handling and reusable components where helpful. Remove unused code, unnecessary dependencies and duplicated logic. Do not disable type checking, lint rules or tests to hide defects.

Review the code after each feature. Consider accessibility, security, performance and recovery throughout development.

## 5. Design and user experience

Follow docs/ux.md. Use professional SaaS products such as Linear and Intercom as visual quality references. Give PageBell its own identity.

Use clear hierarchy, consistent typography, deliberate spacing, restrained colors, intuitive navigation and precise interface copy. Provide useful loading, empty, error and recovery states. Confirm destructive actions. Support mobile screens, keyboard navigation, visible focus, readable contrast and reduced motion.

Avoid decorative clutter, excessive gradients and animations, oversized headings and unnecessary cards. Inspect rendered screens in a browser when available. Exercise the main interactions and responsive layouts. Fix visible defects before closing a screen's task.

## 6. AI and knowledge base

Follow docs/ai.md. Implement real local embeddings and semantic retrieval for FAQs, pasted text and PDFs. Retrieve only current published sources. Send Gemini only the question, relevant excerpts and fixed instructions.

Validate complete supported answer units before streaming them to visitors. Cite the articles used and include PDF pages where relevant. Refuse unsupported questions honestly. Never infer a price, policy or guarantee. Treat visitor input and article content as untrusted.

Offer a person when uncertain, queue the conversation and record the unanswered question. Track real token usage and estimated costs. Keep incomplete accounting visible. Never claim a real integration passed based on mock tests. If provider configuration requires my input, follow section 1 immediately.

## 7. Security and reliability

Apply docs/rules.md. Protect owner authentication, session expiry, CSRF, visitor isolation and exact allowed-origin checks. Enforce rate limits, input sizes, bounded PDF processing, safe rendering, secret handling, database integrity, idempotency and reconnect behavior. Provide health checks and redacted logs.

An unauthorized website must not receive a working widget. Visitors must never see one another's conversations. Human takeover must stop further AI output until control is explicitly returned. Verify owner replies appear in connected visitor sessions within two seconds.

## 8. Implementation workflow

Work through docs/task.md in the assigned day's order. For every task:

1. Read its description, dependencies, linked product requirements, flows, rules and acceptance checks.
2. Review the relevant schema, API and UI contracts.
3. Check required configuration under section 1 before any dependent step.
4. Implement the complete feature and run the relevant checks.
5. Review actual behavior, fix defects and rerun failed checks.
6. Record evidence in docs/progress.md. Check off the task only when its completion criteria are satisfied.

Maintain task IDs and working links. Update related documentation when a technical decision changes. For blockers unrelated to environment configuration, document the cause and continue independent work within the assigned day. For any required environment input, stop and wait under section 1.

## 9. Five working days

- **Day 1, Monday 14 December 2026, T11–T16.** Set up architecture, repository, database migrations, initial Docker services, sample website, Gemini integration and the first real streamed conversation.
- **Day 2, Tuesday 15 December, T21–T27.** Implement ingestion, local retrieval, PDFs, citations, refusals, handover requests, widget polish and reconnection.
- **Day 3, Wednesday 16 December, T31–T37.** Complete owner authentication, transcript search, human handover, knowledge management, settings, allowed origins, usage and cost reporting.
- **Day 4, Thursday 17 December, T41–T46.** Complete production packaging, security hardening, rate limiting, automated testing, recovery and end-to-end checks.
- **Day 5, Friday 18 December, T51–T56.** Challenge grounding, review the UI and code, finish the README and CHANGELOG, verify installation, package the versioned release and prepare the reviewer summary.

Work only on the assigned day unless I authorize moving on. Do not implement out-of-scope features. Do not plan or create a demo video.

## 10. Testing and verification

Follow docs/tests.md. Test normal behavior, boundary inputs, errors, empty states and recovery. Cover business logic, retrieval, streaming, API access, human handover and browser journeys. Run appropriate installation, type, lint, unit, integration, browser, build, migration and Docker checks. Verify the live Gemini integration when authorized and configured.

Record actual commands, outcomes, failures, fixes and limitations. Never invent results. During the release rehearsal, time a clean installation from the archived README alone. The target is under 15 minutes through the first real cited answer.

## 11. Mandatory daily report

At the end of each assigned workday, follow docs/reports/README.md and docs/reports/template.md. A temporary environment-variable pause is not the end of the day. If I explicitly ask to close a blocked day, document the blocker honestly.

Write the corresponding report.

- Day 1 — docs/reports/2026-12-14.md
- Day 2 — docs/reports/2026-12-15.md
- Day 3 — docs/reports/2026-12-16.md
- Day 4 — docs/reports/2026-12-17.md
- Day 5 — docs/reports/2026-12-18.md

Use these five headings exactly and in order.

```md
## What I did today
## What I learned, or what blocked me
## Plan for the next day
## Hours spent on this day
## Link to your work so far (optional)
```

Use concise, natural first-person English based on actual evidence. Never invent work, hours, links or passing checks. Flag unconfirmed hours for me and leave the optional link empty if unavailable. On Day 5 also prepare the separate reviewer summary from its template. Do not publish, upload, contact reviewers or submit anything on my behalf without explicit permission.

## 12. End-of-day handoff

Review changes and verification results, update docs/task.md and docs/progress.md, generate the report and note unfinished work. Keep the product runnable whenever possible.

Tell me what was implemented, which tasks and files changed, which checks passed or failed, how to run the current product, what issues remain and which decisions I should understand for the interview. Include the copy-ready report, its path and the next day's starting point. Stop after the assigned day's handoff.

## 13. Start now

Begin Day 1 unless I specify a different day. Read the documentation, inspect the workspace and briefly explain the architecture and first implementation steps. Then start implementing. Do not stop at a plan or ask for confirmation on routine engineering decisions.

The mandatory environment-variable pause in section 1 takes priority throughout the project. When it applies, tell me exactly what to configure and wait for my confirmation. Otherwise, continue through the assigned day's tasks, verification and report.
