# Interaction and writing guide

[Guide](README.md) · [Tasks](task.md) · [Coverage](coverage.md) · [Progress](progress.md)

The launcher should feel like part of the shop. The console should help an owner answer a waiting customer first. Use familiar labels, predictable layouts, restrained type and one obvious primary action per state. Show “AI assistant” and “Shop team” as distinct speakers. Avoid fabricated staff names, avatars, availability indicators or response estimates.

## Visitor experience

### Before the first send

Mount one fixed launcher after [F02](flows.md#f02-open-an-embedded-widget) succeeds. Use a minimum 44 by 44 CSS pixel target and a visible focus ring. Give it an accessible name such as “Open chat with Alder Bicycle Works.” Expose expanded state. Opening shows the business name, the greeting, a close control, a conversation log, a visible person action and a labeled message field. Explain the data boundary before Send.

> AI replies use this shop’s published information. Your question and relevant excerpts are sent to Google Gemini. The shop stores this conversation. Please leave out passwords and payment details.

Display the greeting once as UI copy. A launcher click alone never adds a counted message or spends model tokens.

### Conversation states

| Moment | Visitor-facing wording or behavior |
| --- | --- |
| Question accepted | “Checking the shop’s information…” appears until a supported answer or fallback arrives. |
| Supported | A readable paragraph with a button such as “Source · Service prices” or “Repair policies · Page 2.” Expand the exact excerpt inline. |
| Unknown | “I don’t know from the information I have. I’ve flagged your question for the team. Would you like a person to reply?” Keep “Talk to a person” visible. |
| Waiting | “Your request is in the team’s inbox. You can add details here.” Show “Request sent” once confirmed. Do not imply someone is online. |
| Owner joins | “A team member has joined.” Label replies “Shop team.” |
| Assistant resumes | “The AI assistant will answer your next question.” |
| Closed | “This conversation has ended.” Keep history visible and offer “Start new chat.” |
| Upstream failure | “I can’t check the answer right now. I’ve sent your question to the team.” Use only after the handover transaction commits. |
| Disconnected | “Reconnecting…” keeps the transcript and draft. On sustained failure, provide “Try again.” |
| Expired | Clear private content and show “This session has expired. Start a new chat to continue.” |
| Throttled | “You can send another message in 23 seconds.” Use the real retry time. Never discard the draft. |

Make Send disabled for whitespace or oversize input. Use Enter to send and Shift+Enter for a newline. Respect IME composition. Keep a direct handover control active during generation. Show delivery errors next to the affected message. Preserve a visitor's scroll position when reading older messages and offer a “New messages” button.

### Layout and access

Use a native modal dialog inside the shadow root, with a descriptive heading, sensible initial focus, keyboard containment, Escape to close and focus restored to the launcher. When collapsed, the rest of the site remains usable. Do not steal focus on page load or when new messages arrive. Keep the conversation subscribed after collapsing if authorized, with an unread indicator. Use a polite log or dedicated live region for finalized messages, with partial updates excluded from repeated announcements. Follow the [WAI dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/).

On desktop use a compact panel near the chosen corner, around 380 pixels wide with a height constrained to the viewport. On mobile use the available dynamic viewport and safe-area padding. Keep the composer above the keyboard. Reset inherited widget typography and box sizing explicitly. Test a host with aggressive global styles. In the console, support keyboard-only use, narrow screens and 200% zoom too. See [R17](rules.md#r17-accessibility-and-isolation).

## Owner console

Use a compact navigation bar with **Inbox**, **Knowledge**, **Usage** and **Settings**. Put account, logout and service status in the shared shell. Keep non-sensitive filters in the URL. Keep search text in memory and submit it in a private request body. On small screens use a list and detail view with a back action that restores filters. Do not render private content before session validation.

| View | Primary work | Edge states |
| --- | --- | --- |
| Sign in | Email and password, show password toggle, submit. | Provide generic sign-in failure, timed retry and a helpful signed-out message. Allow password managers. |
| Inbox | Default to Waiting with a count. Show All, AI, Human and Closed filters. Search message text. Sort by recent activity. Show reason, last message and local time. | “No one is waiting. View all conversations.” Distinguish empty history, no matches and connection loss. |
| Transcript | Show chronology, source snapshots and why help was requested. Place “Take over,” reply, “Return to AI” and “Close conversation” according to [R13](rules.md#r13-conversation-control). | Confirm closing. Disable reply until ownership is current. A stale state preserves the draft and refreshes controls. |
| Knowledge | Show title, type, last update and publication status. Offer FAQ, pasted text and PDF. Preview extracted content and warnings. | Explain limits before upload. Show indexing, failed replacement with previous version still live, retry and retirement confirmation. |
| Usage | Provide date range, counts by sender, total tokens with breakdown, estimated USD and missing-record count. List unanswered text, reason, day and resolution status. | Separate service interruptions from missing information. An empty interval shows zero activity. Missing cost data shows “Unavailable” or a labeled partial estimate. |
| Settings | Live preview, name, greeting, color, corner, timezone, exact origins and a copyable script tag. | Explain full origins with an example. Warn before removing the last site. Confirm a successful save and identify unsaved changes. |
| Status | Show local model readiness, worker state, latest sanitized provider result and request ID for a failure. | Never print credentials or a provider response. Explain how to reach the operator guidance. |

Use original copy appropriate to an owner. No dummy charts, fake trends, inactive buttons or hardcoded counters. Every list needs separate loading, permission, empty, error and retry states. Check the finished product against [V02](tests.md#v02-embedding-and-access), [V09](tests.md#v09-transfer-and-latency), [V10](tests.md#v10-transcript-accuracy) and [V11](tests.md#v11-settings-and-website-admission).
