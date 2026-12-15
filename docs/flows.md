# User and operator flows

[Guide](README.md) · [Tasks](task.md) · [Coverage](coverage.md) · [Progress](progress.md)

Read these as journeys through a working installation. Each paragraph states what someone does, what the product changes and how it responds when something goes wrong. The [work plan](task.md) assigns them to days.

## F01 Install the shop

The installer extracts the versioned archive, opens the product README and checks Docker, available ports and access to the configured Gemini model. They copy the environment example, set private values and run the documented Compose command. The installer service migrates the database and indexes the sample once. The owner signs in, opens the shop and asks the price of a flat repair. The answer cites Service prices. If setup fails, the installer sees which check failed and can safely retry without erasing data or resetting the password. See [R02](rules.md#r02-configuration-and-secrets) and [R20](rules.md#r20-installation-integrity).

## F02 Open an embedded widget

The owner pastes the generated script into a website. The loader asks the chat server to check the browser’s origin before it adds any interface. An approved page gets one launcher even if two copies of the script exist. The visitor opens it, reads the greeting and processing notice and can type immediately. A blocked page stays unchanged. A temporary server failure allows a bounded retry without exposing a chat panel to an unapproved origin. See [R04](rules.md#r04-website-admission), [R05](rules.md#r05-visitor-boundary) and [R17](rules.md#r17-accessibility-and-isolation).

## F03 Ask a supported question

The visitor asks about a flat repair. The widget shows one pending message, acknowledges it when saved and announces that it is checking the shop’s information. The server finds relevant local passages and requests a streamed answer from Gemini. As complete supported passages arrive, the visitor sees answer text and opens its source to inspect the title and excerpt. The final message replaces the partial rendering in place. If support is insufficient, the conversation follows [F05](#f05-handle-a-missing-answer). See [R08](rules.md#r08-retrieval-boundary), [R09](rules.md#r09-provider-boundary), [R10](rules.md#r10-supported-answers-only) and [R11](rules.md#r11-citation-integrity).

## F04 Reconnect without losing a turn

The visitor loses connectivity after selecting Send. The widget shows “Reconnecting…” and retains the pending text and request ID. It reconnects with its last applied event number, reconciles the saved transcript and retries an unacknowledged submission using that same ID. If the server has finished, the final response appears once. If the session has expired, the visitor can start a new conversation and the old thread stays private. A disconnected owner similarly resumes the inbox without sending a second reply. See [R05](rules.md#r05-visitor-boundary), [R14](rules.md#r14-exactly-one-accepted-action) and [R15](rules.md#r15-delivery-and-recovery).

## F05 Handle a missing answer

The visitor asks for the price of replacement brake pads. The price list only says that pads cost extra. PageBell explains that it does not know, offers a person and immediately puts the thread in the owner’s waiting queue. The owner sees the exact question in Unanswered. If the visitor selects “Talk to a person,” the existing request is confirmed once. If no one is present, the widget keeps accepting messages and makes no claim about a response time. See [R10](rules.md#r10-supported-answers-only), [R12](rules.md#r12-handover-reasons-and-gaps) and [R13](rules.md#r13-conversation-control).

## F06 Ask for or take control

The visitor selects “Talk to a person” or types “Can I speak to a human?” The thread appears live in Waiting with a reason. New messages join that thread without calling Gemini. An owner can also open an active assistant conversation and select “Take over.” The server immediately prevents late answer fragments from reaching either view. If another owner tab acted first, the stale tab refreshes the conversation and preserves its draft. See [R12](rules.md#r12-handover-reasons-and-gaps), [R13](rules.md#r13-conversation-control) and [R14](rules.md#r14-exactly-one-accepted-action).

## F07 Reply and finish a conversation

The owner selects “Take over” on a waiting chat. The visitor sees that a person joined. The owner sends a reply and sees delivery reflected in the live transcript. The visitor reads the reply within two seconds on an active connection and responds in the same thread. The owner may return control to the assistant for the next visitor message, or close the thread. A closed transcript stays readable, and the visitor may start a new chat. Neither action automatically marks a knowledge gap as fixed. See [R13](rules.md#r13-conversation-control) and [R15](rules.md#r15-delivery-and-recovery).

## F08 Sign in and sign out

The owner visits the console. A visitor without an owner session sees the sign-in form. A correct email and password open the inbox. Wrong credentials produce the same generic error, and repeated failures lead to a timed retry. After sign-out or expiry the console removes private state, closes subscriptions and requires sign-in again, including in other tabs. A direct request to a private route is checked independently. See [R03](rules.md#r03-owner-boundary) and [R06](rules.md#r06-resource-limits).

## F09 Locate a conversation

The owner starts in Waiting, chooses All, searches for “brake pads” and filters by state or date. Each result shows a safe excerpt, time and status. Opening a result reveals messages in order, highlights the match and exposes any historical source details. New activity updates the list without moving the reading position. Clearing filters restores the list. An empty search shows how to widen the query. See [R03](rules.md#r03-owner-boundary), [R11](rules.md#r11-citation-integrity) and [R15](rules.md#r15-delivery-and-recovery).

## F10 Add an FAQ or text article

The owner chooses an FAQ and enters a title, visitor question and answer, or chooses Text and pastes paragraphs under a title. They review the content and select “Publish.” Missing fields are identified in place. A valid submission shows “Indexing” until all local vectors are ready. Once it shows “Published,” a new visitor question can retrieve it. If indexing fails, the owner sees what to correct and can retry. See [R07](rules.md#r07-publishing-and-uploads) and [R08](rules.md#r08-retrieval-boundary).

## F11 Upload a PDF

The owner selects a titled PDF and sees the file and page limits before submitting. The worker extracts searchable text page by page, reports pages with no readable text and publishes only usable content. The owner checks the extracted text and asks a question answered on page two. The resulting citation says “Page 2.” A protected, damaged, oversized or image-only file produces a specific recovery instruction. The owner can replace it or paste the text. See [R06](rules.md#r06-resource-limits), [R07](rules.md#r07-publishing-and-uploads) and [R11](rules.md#r11-citation-integrity).

## F12 Replace or retire knowledge

The owner edits a price or uploads a replacement document. The prior published revision still answers while the replacement is indexing. Successful publication replaces the old index atomically. A failed edit leaves the prior revision intact. The owner can confirm retirement, which prevents future retrieval even if an earlier job finishes late. An old transcript still identifies the excerpt that supported its answer. See [R07](rules.md#r07-publishing-and-uploads), [R08](rules.md#r08-retrieval-boundary) and [R11](rules.md#r11-citation-integrity).

## F13 Brand the launcher

The owner changes the shop name, color, position and greeting in Settings. The preview shows the proposed appearance and reports any validation or contrast problem. Saving updates the next approved bootstrap. An already open chat keeps its transcript. An invalid or stale save preserves the form and offers a clear recovery action. The owner can copy the current tag or select it manually if clipboard access fails. See [R17](rules.md#r17-accessibility-and-isolation) and [R18](rules.md#r18-settings-integrity).

## F14 Authorize another website

The owner adds an exact website origin, saves and pastes the same one-line tag on a new HTML page at that origin. The page now shows the launcher. A different port, sibling subdomain or lookalike host still fails. When the owner removes that origin, live subscriptions end, new requests fail and the launcher disappears on revocation or the next bootstrap. Adding it again requires a fresh session. See [R04](rules.md#r04-website-admission), [R05](rules.md#r05-visitor-boundary) and [R18](rules.md#r18-settings-integrity).

## F15 Understand spend and close a gap

The owner chooses a date range in Usage, checks messages, token categories and the estimated cost, then opens an unanswered question. A missing usage record is identified separately. The owner can jump to the exact message, reply from the inbox, publish a new FAQ and verify it in a fresh assistant chat. The owner explicitly marks the question resolved and can reopen it later. The original question remains in the historical totals. See [R12](rules.md#r12-handover-reasons-and-gaps) and [R16](rules.md#r16-honest-analytics).

## F16 Recover from service limits

A visitor exceeds the message allowance. The widget keeps the draft, shows the retry time and avoids repeated submissions. If Gemini times out or returns a quota error after acceptance, the service stops generation, explains that it cannot check the answer now and alerts the owner. The saved thread still accepts human replies. The operator can correlate the error with a redacted request ID and see whether the issue is local or upstream. See [R06](rules.md#r06-resource-limits), [R12](rules.md#r12-handover-reasons-and-gaps) and [R19](rules.md#r19-operations-and-privacy).

## F17 Rehearse the release

The candidate builds the archive from a clean checkout. Another operator or a fresh test environment uses only its README, starts a timer, opens the sample, obtains a real answer and records elapsed time. They add fresh content, test an independently hosted page, exchange human replies, restart and remove the installation. If they need an undocumented command, the candidate fixes the instructions or product, rebuilds and repeats the test. See [R20](rules.md#r20-installation-integrity) and [R22](rules.md#r22-submission-integrity).

## F18 Close a working day

At day close, even when blocked, the coding agent reviews that day’s changes and checks, updates the work log and writes one dated report draft. It uses the five portal fields, records any unverified work honestly and leaves hours for the candidate when unknown. The candidate reviews the draft, confirms their hours and submits it on the project page. Late work keeps its real date. See [R21](rules.md#r21-daily-reporting) and the [report procedure](reports/README.md).

## F19 Prepare the reviewer handoff

On Friday the agent writes the normal report and a short reviewer summary. The candidate checks the release archive, README and supporting materials, then provides a single viewable sharing link. The candidate checks access while signed out and submits on the project page. Missing evidence or a missing link stays visibly unresolved. The coding agent never invents a submission confirmation. See [R21](rules.md#r21-daily-reporting) and [R22](rules.md#r22-submission-integrity).
