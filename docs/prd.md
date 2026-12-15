# PageBell product requirements

[Guide](README.md) · [Tasks](task.md) · [Coverage](coverage.md) · [Progress](progress.md)

**Version 1.0 target · 14–18 December 2026 · One business per installation**

A visitor asks “What do you charge to fix a puncture?” PageBell finds the owner’s price list, answers “A flat repair costs $18 per wheel, including a standard inner tube and labor,” and shows **Service prices**. If the visitor then asks what replacement brake pads cost, the shop has supplied no price. The assistant says so, offers a person and puts the exact question in the owner’s queue. The owner can answer immediately and later publish the missing information.

## Who needs what

| Person | Job | Evidence of success |
| --- | --- | --- |
| Website visitor | Get a dependable answer without creating an account. | See the source, switch to a person and continue after a network drop. |
| Business owner | Control what is said, respond to exceptions and understand costs. | Update a policy without a deploy, find a conversation and close a gap. |
| Site installer or reviewer | Run the product independently and add it to an existing site. | Start a clean installation, copy one tag and observe origin enforcement. |

The core promise is that published shop information determines the answer. The owner is responsible for its accuracy. PageBell hosts the database, retrieval, interface and application on the operator’s machine. Google processes selected text for generation. This deployment requires network access to Gemini.

## Scope and acceptance

Each requirement below is required for the submission. Links lead to the corresponding journeys and test cases. The [coverage index](coverage.md) also maps implementation tasks to requirements.

### P01 Installation and sample business

Ship a Compose stack, migrations, sample storefront and real indexed [shop articles](sample-data.md). A reviewer starting with Docker Compose, a working Gemini key and the release README alone can reach a cited answer in **under 15 minutes**. A restart must preserve owner changes. See [F01](flows.md#f01-install-the-shop) and [V01](tests.md#v01-installation-and-seed).

### P02 Embed on an existing website

The owner can copy one script tag into a new page. A permitted host gets a single accessible, styled launcher and a mobile conversation view. A denied host gets no chat interface or site configuration. Host CSS and cookie restrictions must not break basic use. See [F02](flows.md#f02-open-an-embedded-widget), [F14](flows.md#f14-authorize-another-website) and [V02](tests.md#v02-embedding-and-access).

### P03 Live answers and recovery

Send questions to a real Gemini stream. Show useful, supported text progressively and attach the article title, excerpt and PDF page when relevant. Restore committed history after reload or reconnect without duplicate questions or duplicate charges. See [F03](flows.md#f03-ask-a-supported-question), [F04](flows.md#f04-reconnect-without-losing-a-turn), [V03](tests.md#v03-streaming-from-provider-to-widget) and [V04](tests.md#v04-retries-and-reconnect).

### P04 Knowledge that owners can change

Support create, list, inspect, edit or replace, publish and retire for FAQs, pasted text and text-based PDFs. Show processing outcomes. Compute embeddings locally. Only the active published version may answer new queries. See [F10](flows.md#f10-add-an-faq-or-text-article), [F11](flows.md#f11-upload-a-pdf), [F12](flows.md#f12-replace-or-retire-knowledge), [V05](tests.md#v05-knowledge-changes-and-local-retrieval) and [V06](tests.md#v06-pdf-ingestion).

### P05 Grounding and gaps

Decline unsupported prices, exceptions, policy details and attempts to override instructions. Show a human option and automatically surface an uncertain question in both the live queue and the unanswered list. The owner can open the transcript and record how the gap was handled. See [F05](flows.md#f05-handle-a-missing-answer), [F15](flows.md#f15-understand-spend-and-close-a-gap), [V07](tests.md#v07-gaps-and-handover-intent) and [V08](tests.md#v08-grounding-and-abuse-resistance).

### P06 Human support

A visitor can use a button or explicitly ask in text. The owner can also intervene mid-answer. A person takes exclusive control until the owner returns the thread to the assistant or closes it. On a healthy connected session, every measured owner reply appears in the widget **within two seconds of Send**. See [F06](flows.md#f06-ask-for-or-take-control), [F07](flows.md#f07-reply-and-finish-a-conversation) and [V09](tests.md#v09-transfer-and-latency).

### P07 Transcript console

Provide a live queue, full chronological transcripts, message search, status filtering and a clear distinction between visitor, assistant, system and owner. Opening old results must preserve context and cited history. See [F09](flows.md#f09-locate-a-conversation) and [V10](tests.md#v10-transcript-accuracy).

### P08 Owner settings

Let an owner customize display name, brand color, corner and greeting, preview the result, manage allowed website origins and copy the tag. Saved settings survive restarts and invalid changes leave the working configuration intact. See [F13](flows.md#f13-brand-the-launcher), [F14](flows.md#f14-authorize-another-website) and [V11](tests.md#v11-settings-and-website-admission).

### P09 Usage and cost

Provide period totals for messages by sender, model tokens, estimated USD cost, incomplete accounting and a searchable path from each unanswered question to its conversation. The console explains how an estimate differs from a bill. See [F15](flows.md#f15-understand-spend-and-close-a-gap) and [V12](tests.md#v12-usage-accuracy).

### P10 Access and operational safety

Require owner login, protect every private route, validate origins and capabilities, apply per-visitor limits, keep credentials server-side, cap uploads and process untrusted input safely. Disclose the external processing before the first send. See [F08](flows.md#f08-sign-in-and-sign-out), [F16](flows.md#f16-recover-from-service-limits), [V13](tests.md#v13-authentication-and-privacy) and [V14](tests.md#v14-request-limits-and-failure-behavior).

### P11 Reliability and release

Show actionable errors and health, provide useful redacted logs and automated tests, document known limits and ship versioned source with README and CHANGELOG. Rehearse install, configuration, use, troubleshooting, upgrade safety and removal. See [F17](flows.md#f17-rehearse-the-release), [V15](tests.md#v15-operational-recovery) and [V16](tests.md#v16-release-rehearsal).

### P12 Evidence and reporting

Finish each working day with a truthful draft in the portal format. On Day 5 add a reviewer summary, verified result details and the single submission link when available. The candidate reviews and submits. See [F18](flows.md#f18-close-a-working-day), [F19](flows.md#f19-prepare-the-reviewer-handoff) and [V17](tests.md#v17-daily-records-and-final-handoff).

## Deliberate boundaries

Voice chat, payments in chat and multi-tenant billing are out of scope. Keep the first release to one owner, one site per installation, English source material, typed chat and searchable PDF text. Scanned documents need pasted text. No crawler, CRM, autonomous actions, account-specific order lookups, public signup or separate vector service is needed. The assistant may explain a booking policy but cannot change a booking. No promises of live staffing or guaranteed AI accuracy.

## How the reviewer will judge it

| Area | Weight | What to put in front of the reviewer |
| --- | ---: | --- |
| Installation and end-to-end behavior | 25% | Timed clean run and one new site using the tag. |
| Real usefulness and completeness | 20% | New owner data, an honest refusal and a live owner response. |
| Code quality and structure | 20% | Typed boundaries, migrations, validation, reviewed dependencies and no secrets. |
| UX and writing | 15% | Keyboard and mobile checks, accurate status messages, useful empty states. |
| Reliability, tests and observability | 10% | Repeatable tests, timing evidence, sanitized failure logs and recovery. |
| Documentation and demonstration | 10% | Reproducible README, change history, reviewer walkthrough and recorded results in the summary. |

Use the rubric for prioritization. A high score elsewhere cannot compensate for an installation failure, a fabricated policy or a leaked conversation.
