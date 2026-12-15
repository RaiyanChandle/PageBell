# Daily report procedure

[Guide](../README.md) · [Tasks](../task.md) · [Coverage](../coverage.md) · [Progress](../progress.md)

The project page is the official record. Generate one Markdown draft at the end of each working day, using the five headings in [template.md](template.md). The candidate checks the wording and hours, then submits through the portal. If a day is missed, the portal permits late filing through the end of Day 5 and marks it late. Preserve the real dates. Do not infer a precise deadline time.

## Schedule

| Project day in Asia/Kolkata | Draft to write in this folder | Suggested focus only if supported by that day’s evidence |
| --- | --- | --- |
| [Monday 14 December](../task.md#day-1) | `2026-12-14.md` | What ran on the sample page, model connectivity and the next retrieval step. |
| [Tuesday 15 December](../task.md#day-2) | `2026-12-15.md` | Source ingestion, a verified citation, one refusal and widget recovery. |
| [Wednesday 16 December](../task.md#day-3) | `2026-12-16.md` | Owner workflows, actual handover timing and knowledge changes. |
| [Thursday 17 December](../task.md#day-4) | `2026-12-17.md` | Installation, security checks, observed failures and fixes. |
| [Friday 18 December](../task.md#day-5) | `2026-12-18.md` | Final build, clean-install evidence, residual risks and submission status. |

## Closeout checklist

1. Read [the progress record](../progress.md) and inspect the current changes, actual test output and dated evidence. Separate implementation, testing and pending verification. When nothing ran, say what prevented it.
2. Create the scheduled file from the template, or update the same file when resuming. Preserve candidate-authored content and submitted versions. Record corrections separately if already submitted. Never mass-generate completed reports for future days.
3. Replace the prompts with a short first-person draft in simple English. Use concrete outcomes the candidate can defend in discussion. Mention one observed lesson or blocker and its effect. Give a specific next step. Keep commands and sanitized logs in supporting evidence unless a short excerpt helps explain a blocker.
4. Use actual candidate-confirmed hours only. If unavailable, write **Needs your confirmation** and flag the draft as awaiting review in progress. Do not use a planned time budget, an agent timer, a guess or a fabricated zero.
5. For Days 1–4 leave the optional link field empty unless the candidate supplied a real shareable work link. A local path or an unshared private repository does not meet that need. Never include credentials, customer transcripts or internal logs in public links.
6. Show the draft to the candidate. Update its status from missing to drafted or awaiting confirmation. Record submitted only on explicit confirmation. A report task can close when the truthful draft exists, while the portal status remains pending.

## Day 5

Write the five-field Friday report even when the release has unresolved issues. Under “Plan for the next day” describe the actual next step, such as addressing review feedback, or state that no further project day is scheduled. Do not invent a sixth workday.

Create `final-summary.md` from [the reviewer template](final-summary-template.md) beside Friday’s report. Use one viewable Google Drive folder link, or a GitHub link if the candidate chooses it. Prefer keeping development private. Check the final ZIP and README, confirm all required submission materials against the portal and verify the link while signed out. A candidate-provided unverified link must be labeled unverified. If the link is missing, record it as pending and never present the handoff as ready to submit.

The candidate reviews and submits on the project page. No external sharing or communication is authorized by these instructions. See [F18](../flows.md#f18-close-a-working-day), [F19](../flows.md#f19-prepare-the-reviewer-handoff), [R21](../rules.md#r21-daily-reporting), [R22](../rules.md#r22-submission-integrity) and [V17](../tests.md#v17-daily-records-and-final-handoff).
