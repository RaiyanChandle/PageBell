# PageBell implementation guide

**Five working days · 14–18 December 2026 · Product target v1.0.0**

PageBell is a working name for the support widget and owner console. This pack gives a coding agent its requirements, technical contracts, test cases and daily reporting procedure. Place the top-level [AGENTS.md](../AGENTS.md) and this entire `docs/` directory together at the repository root. Keep the relative paths unchanged.

## First session

Open the project folder in the coding agent. If it does not automatically read AGENTS.md, give it this prompt.

> Read AGENTS.md, docs/prd.md and docs/task.md. Start Day 1 of PageBell. Build the real first visitor turn with the requested Gemini model, following each linked flow, rule and test. Update docs/progress.md with actual evidence. At day close, generate the five-field report using docs/reports/README.md, flag any missing hours and leave submission to me. Stop after the Day 1 handoff.

For subsequent days, tell the agent the day number and any confirmed hours. If interrupted, say “Resume the current day from docs/progress.md.” To end early, say “Close today and prepare my report from the work actually completed.”

## Five deliverables

| Day | What should work by close | What to open |
| --- | --- | --- |
| Mon 14 Dec | One real streamed answer on the sample site. | [Day 1](task.md#day-1) |
| Tue 15 Dec | Local retrieval, citations, refusals and a resilient widget. | [Day 2](task.md#day-2) |
| Wed 16 Dec | Owner console, knowledge edits, live handover, settings and costs. | [Day 3](task.md#day-3) |
| Thu 17 Dec | Production Compose, limits, recovery and repeatable tests. | [Day 4](task.md#day-4) |
| Fri 18 Dec | Verified versioned release, final report and reviewer summary. | [Day 5](task.md#day-5) |

## Find the right document

| Question | Read |
| --- | --- |
| What must the product achieve, and what is out of scope? | [PRD](prd.md) |
| What do I build next, and how do I prove it? | [Tasks](task.md), [coverage](coverage.md), [progress](progress.md) |
| What happens for the visitor, owner or installer? | [Sentence-based flows](flows.md), [interface and writing](ux.md) |
| Which behavior must stay consistent? | [Rules](rules.md) |
| How do I implement the backend, data and streams? | [Architecture](architecture.md), [schema](schema.md), [API](api.md) |
| How should Gemini answer, refuse and account for usage? | [AI and retrieval](ai.md), [sample business and question set](sample-data.md) |
| How do I verify and ship the build? | [Tests](tests.md), [installation and release](release.md) |
| How do I close a day and prepare Friday’s submission? | [Report procedure](reports/README.md), [five-field template](reports/template.md), [reviewer summary](reports/final-summary-template.md) |

## How the links work

P identifies a product requirement, T a task, F a prose flow, R a rule, S a schema section and V a verification case. Follow [T33](task.md#t33-complete-human-control-in-both-directions) to see how owner control connects to [F07](flows.md#f07-reply-and-finish-a-conversation), [R13](rules.md#r13-conversation-control) and [V09](tests.md#v09-transfer-and-latency). Use [coverage](coverage.md) to work in reverse.

The exact model is [Gemini 3.5 Flash-Lite](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite). The suggested stack, product name, sample shop, extractive answers and numeric operating limits are design decisions for this build. The company’s criteria and the candidate's instructions govern scope. These Markdown files do not contain an app, live key, test results or previously submitted reports.
