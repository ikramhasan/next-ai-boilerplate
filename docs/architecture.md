# The durable chat

How a Claude answer survives reloads, closed tabs, the stop button and server
crashes, and where each piece lives. Rules for changing it are in AGENTS.md
("Durable runs").

## Moving parts

| Piece              | File                                                                                     | Role                                                                                                                                                                               |
| ------------------ | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/chat`   | `src/lib/ai/chat/start-turn.ts`                                                          | Validates, enforces limits, works out the turn from the database (never from client-sent history), starts the run, saves the user message, streams the run back.                   |
| The turn           | `src/workflows/chat-turn.ts`                                                             | One `"use workflow"` run per assistant turn: a `WorkflowAgent` (AI SDK) streaming into the run's durable stream, a stop hook, a title step, a final save.                          |
| Model              | `src/lib/ai/chat/model.ts`, `meter.ts`                                                   | Wraps Anthropic (or the mock) inside each model step: loads attachment bytes, meters the call into `model_call`, times reasoning.                                                  |
| Steps              | `src/lib/ai/chat/turn-steps.ts`, `src/lib/ai/tools/`                                     | The turn's own steps (save, title, mark the kept call) and the tools.                                                                                                              |
| Stream pipeline    | `src/lib/ai/chat/stream.ts`                                                              | Raw durable stream to UI chunks, with usage as message metadata. The POST, every reconnect and the final save run the same deterministic pipeline, so chunk indexes agree.         |
| Reconnect          | `/api/chat/[chatId]/stream`, `/api/chat/[chatId]/runs/[runId]/stream`                    | Replay a run's stream from a chunk index.                                                                                                                                          |
| Stop               | `/api/chat/[chatId]/stop`                                                                | Resumes the run's hook with `stop`.                                                                                                                                                |
| Client             | `src/lib/chat-ui/transport.ts`, `chat-session.ts`, `src/components/chat/chat-screen.tsx` | `useChat` with a transport that reconnects (retrying through outages) and a per-tab session registry.                                                                              |
| Worker             | `src/server-startup.ts`                                                                  | The Postgres World's queue worker, in the server process; delivers jobs to `/.well-known/workflow/v1/flow` over loopback.                                                          |
| Request guard      | `src/request-guard/`                                                                     | Loaded by Node before the server: only the worker's own deliveries (loopback plus a per-process credential) reach the workflow routes; records each request's peer IP.             |
| Usage visibility   | `src/lib/ai/chat/usage-visibility.ts`                                                    | Strips usage from message metadata on its way to a viewer who is not an admin (page, chat JSON, every stream), one chunk out per chunk in. Storage is untouched.                   |
| Admin              | `src/lib/admin/`, `src/app/[locale]/(admin)/admin/`, `scripts/admin.mts`                 | Bans, per-user caps, app switches, read-only views of accounts and usage, and (audited) of a user's chats. See "Admin" below and AGENTS.md.                                        |
| Credits            | `src/lib/credits/`, `usage-store.ts`                                                     | Each `model_call` is charged in credits (cost plus markup); a user's balance is grants minus charges, recomputed per read. See "Credits" below.                                    |
| Attachments        | `src/lib/attachments/`, `/api/attachments`                                               | Uploads checked and turned, once, into what the model reads (WebP, PDF or text); the document converter makes PDFs of Word and PowerPoint. See "Attachments" below.                |
| Connections        | `src/lib/connections/`, `src/lib/ai/tools/composio-*.ts`, `/connections`                 | Outside apps through Composio: four static tools that forward to its meta tools for the run's owner, a synced catalogue, per-user connect and disconnect. See "Connections" below. |
| Custom MCP servers | `src/lib/mcp/`, `src/lib/ai/tools/mcp-*.ts`, `/connections/servers/[id]`                 | Servers users add by address: three static tools that search and call them, a guarded network path, sealed secrets, OAuth. See "Custom MCP servers" below.                         |
| Sharing            | `src/lib/sharing/`, `src/app/[locale]/share/[id]/`, `/api/share`                         | A read-only snapshot of a chat for invited email addresses or anyone with the link; one access predicate, one sanitiser. See "Sharing" below.                                      |
| Memory             | `src/lib/memory/`, `src/lib/ai/tools/memory.ts`, `/settings/memory`                      | A user's saved facts: a snapshot stored in a new user message, two tools that save and delete under caps, a settings page. See "Memory" below.                                     |
| Local replica      | `src/lib/sync/`, `/api/sync`                                                             | The browser's copy of the user's chats: versions stamped at commit, a pull, a hint stream, queued edits. See "Local replica" below.                                                |

## Data model

```
user ─┬─ chat ─┬─ message (a tree: parent_id; branches are siblings)
      │        ├─ chat_share (at most one: the link's id, the snapshot's last
      │        │    │         message, public or invited only)
      │        │    └─ chat_share_recipient (an invited email address)
      │        ├─ share_report (what viewers of its public link reported;
      │        │                nothing about who; settled by an admin)
      │        ├─ message_feedback (the owner's thumbs up/down on an answer,
      │        │                    optional note; one per message)
      │        └─ run (one workflow run = one assistant turn, or the continuation after an approval or answers)
      │              ├─ model_call  (every provider call: started → completed | interrupted;
      │              │               kept with run_id null when the chat is deleted,
      │              │               and with user_id null when the account is)
      │              ├─ tool_call   (one per tool call id)
      │              └─ trace_event (telemetry, metadata only)
      ├─ credit_grant (credits in: one `signup`, any `admin`, one `gift` per
      │               gift, …; append-only)
      ├─ tool_effect (idempotency record of a tool's side effect)
      ├─ attachment  (files in S3/R2: the object the model reads, the upload
      │               when that differs, a thumbnail; page count; linked to
      │               a message once sent)
      ├─ admin       (a grant; written only by the CLI)
      ├─ user_ban    (suspension; expires_at null = until lifted)
      ├─ user_setting (tool permission mode: ask | bypass; memory on/off)
      ├─ memory      (saved memories: one row per entry, `ref` the short id;
      │               source_chat_id set null when that chat goes)
      ├─ mcp_server  (a server the user added: address, sealed secrets, its
      │    │          lists as last read)
      │    ├─ mcp_tool_rule (a tool that runs without asking, by fingerprint)
      │    ├─ mcp_sign_in   (an OAuth sign-in on its way; one use)
      │    └─ mcp_call      (a call in progress: progress, what the server asks)
      └─ connection_session (the Composio session of a chat, or of the
                      user for the connections page)

admin_event  (audit log of admin changes, CLI grants and admins' reads of
              users' chats; append-only)
signup_credit_claim (HMAC of each email that had sign-up credits; outlives
              the account; no reference to user)
app_setting  (one row: signups_enabled, chat_enabled, public_links_enabled,
              referrals_enabled, credit markup, sign-up
              credits; missing = on, defaults from limits.ts)
referral_code (a user's invite code)
referral     (who invited whom, on what terms, and what became of it; either
              side null once deleted)
referral_invite (an address a user invited by email)
referral_day (invite links opened, a number a day)
gift         (credits an admin gives away by code; `ended_at` ends it)
  ├─ gift_code  (a code's SHA-256, its last four characters, uses of max_uses)
  └─ gift_claim (HMAC of each mailbox that had it; outlives the account; no
              reference to user)
email_domain_rule (domains an admin allowed or blocked for sign-ups, over
              the bundled disposable list)
announcement (what admins published; at most one live, ended_at null)
  └─ announcement_dismissal (a user closed it; cascades with the user)
waitlist_entry (an address waiting for, or holding, an invitation; no
              reference to user; deleted with the account of that address)
connection_toolkit (our copy of Composio's catalogue, synced daily)
connection_tool    (cache: is a Composio tool read-only or a write)
```

The Workflow SDK keeps its own copy of each run (inputs, the streamed
output, step results, encrypted) in the `workflow` schema and its queue in
`graphile_worker`. The app's tables are the record; the workflow copy expires
(docs/deployment.md, "Retention").

## One turn, from POST to saved message

1. **POST** `{ id, message, model, effort }`. Rate limit, credits
   (`src/lib/ai/limits.ts`). The plan (submit,
   regenerate, approval, answer) is resolved against stored messages (an
   edit is a submit with `editOf`: see "Editing a sent message"), and
   the attachments its history carries are checked against the
   conversation's budget (see "Attachments"). Then a
   concurrency slot is claimed (`claimTurnStart`: a `turn_start` row,
   checked and inserted under a per-user advisory lock), so parallel
   requests cannot all pass the cap before any of them has a run.
2. **Start the run** with the chat's hook token `chat:<id>`. A second run
   for the same chat conflicts on the token: that is the one-run-per-chat
   guard.
3. **Record the turn** in one transaction: the chat (if new), the user
   message, an empty assistant message `streaming`, the `run` row, and
   `chat.active_run_id`, and the slot's `turn_start` row is deleted (the
   run row counts from now on). A turn that does not start gives its slot
   back. Then the response streams the run from chunk 0; the browser's URL
   becomes `/chat/<id>` once it streams (the chat exists by then).
4. **In the worker**, the agent calls the model in a step. `model.ts` writes a
   `started` `model_call` row (only once the run's `run` row exists and
   names the same user: a run started any other way never calls the model,
   runs a tool or saves into a chat that is not its own), swaps attachment references for their bytes,
   calls Claude, fills in the input-side usage when the response starts, and
   the full usage at the end (`completed`). Tool calls run as their own
   steps; side-effecting tools are idempotent on the tool call id and can
   require approval (the run then ends `awaiting-approval`, and the answer
   starts a continuation run). `askUser` has no `execute`: a call ends the
   run `awaiting-input`, the browser shows the questions, and the answers
   start a continuation run of the same message. The server reads only the
   picked option ids, typed text or skips from the request, checks them
   against the stored questions and builds the tool output itself
   (`questions.ts`); a new message instead dismisses the questions. A new
   chat's title is generated in parallel.
5. **Finish** (`finalizeTurn`): totals from `model_call`, the run-end
   metadata (status, usage, context size, reasoning durations) is written to
   the stream, the stream is closed, read back through the same pipeline, and
   the assembled message is saved exactly as a client sees it, with its tool
   calls, the run's status, and `chat.active_run_id` cleared.

**How an answer shows** (`src/components/chat/message-body.tsx`): its parts
in the order the model sent them, whatever the model. The reasoning and
background tool calls between two things it said are one row where they
happened (`activity-block.tsx`: "Thought for 4s", the call's own sentence,
"Searched the web", "Used 3 tools"), closed by default and while it runs,
opening onto the steps in order. Every other tool call is a row of its own
(`tool-row.tsx`). What the latest answer waits for (an approval, questions,
apps to connect) sits on the composer in a tray (`chat-tray.tsx`); the
message shows one waiting line there, and once answered the request
settles into a row ("Sent a note to your email", "Asked you 2 questions").
A question that takes a typed answer takes it from the composer.

## Refresh, stop, crash

- **Refresh or a closed tab.** The run does not depend on the request. The
  page loads the stored messages and `active_run_id`; the client reconnects
  to the run's stream and skips the chunks it already rendered. Another tab
  follows the same way.
- **Stop.** The stop route resumes the hook; the workflow aborts the agent;
  the abort reaches the model step within about 2 seconds. The partial answer
  is saved as `stopped`, and the cut-off call is recorded as `interrupted`
  (its input usage is known, its output is not).
- **Crash** (`kill -9`, OOM, power). The step that was running has no result.
  When its job lock goes stale (30 s, plus up to 15 s for the next check),
  any live process, or this one after a restart, delivers the run again:
  finished steps are replayed from storage, the interrupted step runs again
  from its start. The client shows "reconnecting" and keeps retrying. The
  dead attempt's model call is marked `interrupted` when the new attempt
  starts. A graceful stop (SIGTERM, a deploy) hands the job back at once
  instead of waiting for the stale window.

## Compaction

A conversation that grows past `COMPACTION_THRESHOLD_TOKENS` (400K, at
most 90% of the model's window: `src/lib/ai/limits.ts`) is summarized by
Claude before the next answer, with Anthropic's on-demand compaction (beta
`compact-2026-09-04`; `src/lib/ai/chat/compaction.ts`). Well before the 1M
window: answers get worse as context grows, and every turn re-reads all of
it.

- **Decided once per turn** by `startChatTurn` (`withCompaction`): only a
  new user message compacts, when the context the latest answer left
  (`usage.contextTokens`) plus the new message reaches the threshold. A
  regeneration starts from its message's summary if it has one (`kept`)
  and otherwise reads its history as it is (it has no new message to carry
  the memory snapshot); approvals and answers continue mid-turn from the
  summary their turn started from. After an attempt that came back without
  a summary, the next waits until the context has grown
  `COMPACTION_RETRY_GROWTH_TOKENS` more. Fixed in `ChatTurnInput.compaction`.
- **The call** is a step before the answer (`compactConversation`,
  `compaction-run.ts`): the conversation before the user message, with the
  answer's model, system prompt, tools and thinking settings and
  `compaction: { type: "summarize" }`. It returns one signed `compaction`
  block and no reply, all at once at the end, so it has one deadline
  (`COMPACTION_TIMEOUT_MS`) and no first-chunk one. It reads the
  conversation's cached prefix when that is probably alive (its last call
  started within `PROMPT_CACHE_WARM_MS`); otherwise it caches only the
  system prompt and tools, since the summary replaces the conversation and
  a cache write of it would never be read. Metered
  as a `model_call` of purpose `compaction` and charged into the answer's
  credits; `@ai-sdk/anthropic` leaves the summary iteration's cache tokens
  out of its sums, so `usage-iterations.ts` adds them back before pricing.
  Anthropic reports a summary's input only at its end, minutes later, so its
  row carries an estimated input's charge from the start (`estimated_*`,
  credits only), replaced by the real one when it completes. No summary (a refusal, a tool call, no credits): the turn reads
  the whole history.
- **Stop** while the summary is written ends the turn at once (`stopped`,
  no answer) and releases the chat's hook, so the next message can start;
  the summary finishes in the background and is kept for that message. Until
  then it holds one of the user's concurrency slots: its row stays
  `started` (`interruptLeftoverCalls` leaves it) and `claimTurnStart` counts
  it. Otherwise stopping one summary after another would run any number of
  paid calls at once.
- **Stored** in `chat_compaction`, keyed to the user message (or to an
  answer, see "Compact now"): summary and
  signature exactly as returned. Stored messages never change, and the
  chat still shows every message. `toModelHistory` sends, from the
  branch's latest summary on, the block first (an assistant message of its
  own) and the messages from its user message on; everything before is
  left out, as the API expects. Thinking made after the block stays valid;
  a second compaction summarizes the old block with the rest.
- **What else follows the summary**: the memory snapshot is attached again
  to the compacting message (the summary replaced the earlier ones; an
  empty memory as `(none)` when the branch had one), and
  the attachment budget counts only files after the latest summary (the
  ones before it are no longer sent).
- **Compact now**: the composer's context ring opens a popover with the
  figures and, on a long chat, a "Compact now" button
  (`POST /api/chat/<id>/compact`, `src/lib/ai/chat/compact-now.ts`). It is a
  run of its own (`src/workflows/compact-chat.ts`, trigger `compact`) with
  the chat's hook token: an answer and a summary exclude each other, stop,
  reconnect and crash recovery work as for an answer, and a message sent
  meanwhile waits in the browser's queue. It writes no message.
  - The summary is made at once and stored for the chat's latest answer,
    covering everything through it (`afterCompaction` tells the two kinds
    apart by the message's role). The next message starts from it: the
    block, then that message, with the memory snapshot attached again. A
    regeneration of the answer itself is another branch and reads the
    history as before.
  - Offered (`canCompactAfter`, asked again by the server) after an answer
    that completed or was stopped, with at least `COMPACT_NOW_MIN_TOKENS` of
    context, not compacted yet: not while an answer is written, not while one
    waits for the user, not offline, and never in a read-only view (no
    composer). The browser and the server compare the same rounded
    percentage.
  - It uses the model and effort of the chat's latest turn, not the picker's,
    since that model's prompt cache holds the conversation.
  - A turn and a summary asked for at the same moment: the one that finds
    the chat taken waits up to 10 seconds for the other and is planned again
    from what it saved (`withFreshPlan`), never started with a history
    planned before. After that it is refused (`run-active`).
  - Limits are a turn's (rate, credits, concurrency). Its cost is added to
    the answer it goes through (`endCompaction`, recomputed from the run's
    calls and `run.message_usage_base`), a stopped or failed one's too; on a
    branch's copied answer, which shows no cost, only the ledger has it. A
    stop cuts the call off and stores nothing, unlike a stop during a turn's
    own summary: there is no message to keep it for.
  - The ring then shows an estimate of what is left (system prompt, tools,
    summary) until the next answer reports the real figure.
  - The browser follows the run as a row that is never stored
    (`compactionRowId`), then marks the answer (`metadata.compactedAfter`):
    the divider stands under it.
- **Outside content**: a summary may retell a web page or a file, so once a
  chat is compacted the memory tools ask in `ask` mode
  (`hasOutsideContent`).
- **On screen**: the answer waits on "Summarizing earlier messages", then
  starts under a divider, "Earlier messages summarized" (message metadata
  `compaction`, from an `app.compaction` stream part). A shared chat's
  viewers get neither. The summary itself is conversation content: no
  screen shows it, and nothing in `src/lib/admin/` reads it
  (`admin-content.test.ts`).
- **Testing**: `mock:compact` under `AI_MOCK` compacts like a real
  threshold, and the mock answers with the summary it read
  (`e2e/compaction.spec.ts`). "Compact now" needs a long chat: the test
  raises the stored `contextTokens`. After a `mock:slow` message its summary
  takes 20 s.

## Editing a sent message

The pencil under a message the user sent turns it into a field. Sending makes
a new version of the message, with the same files, and answers it; "‹ 1/2 ›"
under the message switches between the versions, as it does for answers.

- **Nothing stored changes.** The request is an ordinary submit with `editOf`,
  the id of the stored user message. `submitPath` (`start-turn.ts`) plans the
  turn from that message's parent, so the new message is its sibling; the old
  one, its answers and any share of them stay. Only the chat's own user
  messages qualify; anything else is the same 404 as a missing message. The
  memory snapshot and the compaction summary follow the new branch.
- **A request, not a queued edit:** it starts a turn and spends credits, so it
  needs a connection. It waits while an answer is being written and while
  messages wait to be sent (an edit would empty that queue).
- **A refused edit loses nothing** (`ChatSession.edit`): until the server
  answers with a run, the session keeps what it showed. If the server refuses,
  the conversation comes back and the editor opens again with the text and the
  reason.
- **Switching versions keeps the message where it is on screen**
  (`HoldVersion`, `conversation.tsx`). Messages that come with a version are
  history (`switchedIn`): the scroller never goes to them as if just asked.

## Branching off a chat

Every finished answer has "Branch in new chat": the conversation up to it
becomes a new chat, and the original stays as it is. Rules are in AGENTS.md
("Branching off a chat").

`POST /api/chats/<id>/branch` (`{ messageId }`, ten a minute) calls
`branchChat` (`src/lib/ai/chat/branch-chat.ts`) and answers with the new
chat's `ChatBody`, which the browser puts into its replica and opens. In one
transaction, with the original chat's row locked against deletion:

- **Copied:** the messages on the path to the answer (that version of each
  reply, not its siblings), with new ids, and the summaries
  (`chat_compaction`) among them. The model reads exactly the bytes it read
  in the original, so signed thinking stays valid and the prompt cache can
  still match. Model and effort come along.
- **Not copied:** runs, tool calls, charges, ratings, the share, the pin, the
  archive mark, the connections session (a sandbox starts empty). The credit
  ledger is not touched: branching is free, and the next answer costs what it
  would have cost in the original.
- **Marked:** each copy has `metadata.branched` and no `runId`, so it shows
  no credits and no run details. The line "Branched from ..." comes after the
  last such message on screen; regenerating the last copied answer puts it
  before the new version.

An answer's buttons show a moment before the server has saved it, so the
request waits up to ten seconds for that save. An answer that waits for an
approval or for answers cannot be branched off, nor can one the user moved on
from instead of answering: the copy would ask again.

**Titles.** A chat still without one lends the start of its first message. "Branch · Trip", then "Branch 2 · Trip": the first free number
among the user's chats. A prefix already there, in any language, is taken off
first, so a branch of a branch is the next one rather than "Branch · Branch ·
Trip". It is an ordinary title from then on.

**Where it came from.** `chat.branched_from_chat_id` and
`branched_from_message_id` name the direct parent (a branch of a branch leads
to that branch). `ChatBody.branchedFrom` carries them with the parent's title
for the first render; after that the title comes from the replica, so a
rename shows. The link opens the parent at the answer (`?m=`), after
switching it to that answer's version when another was chosen since (not
while it is answering: then it opens as it is). When the parent
is deleted the column becomes null and the line says so.

**Files.** The text Claude signed can contain a file's address, so a branch
must keep the ids and cannot have copies. A file belongs to one chat
(`attachment.chat_id`) and `branch_attachment` lists the branches that use it
too; it counts once against the quota. Deleting the chat it belongs to moves
it to one of them, and the last chat deletes it. That move locks the
branches' `chat` rows, not their `branch_attachment` rows: a chat being
deleted cascades over those in no fixed order.

Limits: a search finds the shared part of a
conversation in the original and in each branch, and the admin overview counts
copied messages as messages.

## Admin

Admin power (CLI grant + verified email + no ban + two-factor) is
recomputed from Postgres on every request in `src/lib/auth/session.ts`;
nothing else decides it, and nothing in `src/` writes the `admin` table.

**The passkey check.** The admin area (pages, `withAdmin` routes,
`runAdminAction`, every `AdminContext`) also needs a passkey check on the
session in the last 15 minutes (`ADMIN_VERIFICATION_WINDOW_MS`, fixed from
the check, not extended by use; `adminAreaStatus` in `admin-status.ts`,
read by `session.ts` in the same statement as the admin facts). The check
is our own WebAuthn ceremony (`src/lib/auth/admin-verification.ts`, the
only writer of `admin_verification`), not Better Auth's passkey sign-in,
which would mint a session: the challenge is stored on the session's row
(single use, five minutes), only the session user's passkeys are offered
and accepted, user verification is required, and success stamps
`verified_at` on that session (gone with it). The stamp counts only in the
browser that answered (`admin-proof.ts`): it gets a cookie signed for that
session and that moment, so a session cookie stolen before the check is not
let in by the admin's own. `isAdmin` alone stays the
account's standing (its own usage figures, credit exemption, the menu's
link), so the local replica's epoch does not flip every 15 minutes. An
admin without a recent check gets no shell; the page's `requireAdmin`
sends them to `/admin/verify?next=` (the check, or "add a passkey"
without one), which returns them where they were going, query included
(`withSearchParams`). A `withAdmin` route answers that admin's own browser
403 `verify_admin` (`fetchAdmin` sends the page to the check; everyone
else still gets the ordinary 404); an admin action answers
`code: "verify-admin"`, and `useAdminSudo` asks for the passkey in a
dialog (the browser's prompt opens from its button: Safari wants a fresh
click) and sends the action again. Admin sudo (the password every 10
minutes) is unchanged.

A passkey is only as strong as the way it was added, so an admin
account's passkeys (any account with a row in `admin`) follow
`passkeyChangeRule` (`admin-status.ts`), enforced on Better Auth's
passkey endpoints (`security-plugin.ts`, before the fresh-session rule):
adding or removing one needs a passkey check on that session in the last
15 minutes, and the first one needs the password and the two-factor code
proved on that session in the last 10 minutes (`confirmAdminEnrolment`,
stamped as `enrolment_confirmed_at`, tied to the browser like the check; the "Add a passkey" screen asks for
both, then registers the key). Without it, a stolen cookie with the
password, a cookie stolen in the first minutes of a session, or a
phishing proxy relaying one sign-in could add their own passkey and open
the area. `admin:grant` deletes the passkeys an account already has, which
were added without any of this. A lost passkey is recovered by an operator: `admin:revoke`, the
user removes the old passkey in settings (the grant would too),
`admin:grant`, and the first passkey again.

What admins change reaches the chat like this:

- **Ban.** One transaction writes `user_ban`, deletes the user's sessions
  and the `admin_event`; after the commit the sessions are deleted once
  more, then each streaming turn is stopped through its chat hook (as the
  stop button does). From then on: `getCurrentSession` treats the user as
  signed out, `databaseHooks.session.create.before` refuses every new
  session (password, passkey, second factor, Google, email link) with
  `ACCOUNT_SUSPENDED` (only after the credentials checked out),
  `startChatTurn` refuses, and a run the stop missed fails its next model or
  tool step (`waitForActiveRun`). Saving the end of a turn uses plain
  `waitForRun`, so the partial answer is still stored.
  A sign-in racing the ban cannot leave a session behind: the ban holds a
  lock on the user row, so a session insert either commits before it (and
  the ban's delete removes it) or waits for the ban's commit, and
  `databaseHooks.session.create.after` (which Better Auth runs after the
  insert commits) then sees the ban, deletes the session and fails the
  sign-in. Should a session of a banned user exist anyway, every
  `/api/auth/*` request carrying it is refused and deletes it
  (`refuseBannedSession` in `security-plugin.ts`; `get-session` answers as
  signed out), and lifting the ban deletes the user's sessions too
  (`integration/admin-security.test.ts` races sign-ins against bans).
- **Switches** (public links: "Sharing"). `startChatTurn` refuses with `chat-paused` (kind `paused`,
  503) for everyone, admins included; sign-up is refused in `/api/sign-up`,
  in the security plugin (`/sign-up/email`, before the email is looked at)
  and in `databaseHooks.user.create.before` (any other way of creating a
  user). Read per request, no cache.
- **Credits.** The markup and the sign-up amount are `app_setting` columns
  (null: the default), changed under the settings row lock with their
  audit row. A markup change reaches only calls started afterwards
  (`startModelCall` freezes it on the row); a sign-up change only grants
  issued afterwards (accounts that already have one keep it; older
  accounts that never read a balance get the new amount). An adjustment
  is one `admin` row in `credit_grant` plus its `user.credit_adjust` event,
  under the target's row lock; it may leave the balance below zero, which
  stops new turns. Admin accounts are refused as targets (they are never
  blocked for credits anyway). The user page shows granted / used /
  remaining from `readCreditBalance` (never issuing anything), whether the
  sign-up grant exists yet, and the grants with author and reason; runs
  show `run.credit_micros`; usage summaries show credits charged, margin
  and the estimated cost basis (`estimated_cost_nano_usd`) next to cost.
- **Usage visibility.** Usage is admin data. The stored message and the
  durable stream keep everything; the edge (`usage-visibility.ts`) gives a
  viewer who is not an admin only the run status fields,
  `usage.creditMicros` (the answer's credits), `usage.contextPercent` (a
  whole percentage of the answering model's window, computed there from
  `contextTokens`, which never leaves) and `model` / `requestedModel` (the
  fallback notice).

**Reading a user's chats.** An admin can read a user's conversations as the
user sees them (titles, messages, reasoning, tool cards and run details,
question answers, attachments), read-only, starting from that user's page
(which shows a count of chats only; there is no list of everyone's chats).
The rules, which AGENTS.md ("Admin") repeats:

1. **One module.** Content reaches an admin only through
   `src/lib/admin/chats.ts` (`listAdminUserChats`, `getAdminChat`,
   `getAdminChatAttachment`, `getAdminChatRuns`, `getAdminToolPayload`) and its pages
   (`/admin/users/<id>/chats`, `/admin/users/<id>/chats/<chatId>`) and
   routes (`/api/admin/users/<id>/chats/<chatId>/attachments/<attachmentId>`,
   `.../runs`, `.../runs/tools/<callId>`). The rest of `src/lib/admin/` is
   checked by `admin-content.test.ts`: no imports of the tables and loaders
   that hold content, no `chat.title`, no content columns in raw SQL.
2. **Recorded first.** Each read writes its audit row before returning
   anything: `chat.list` for a list (titles are content), `chat.view` for a
   chat, one of its files or its run details, with the user as target and
   `details.chatId`. The insert runs in its own transaction under an
   advisory lock on (admin, action, user, chat), which skips the insert if
   the same admin made the same read in the last
   `ADMIN_CHAT_AUDIT_WINDOW_MS` (30 minutes), so a page with ten thumbnails
   is one row and the log stays readable. If it fails, the read fails. The
   audit log links a `chat.view` to the chat while it exists. Links to these
   pages never prefetch (`prefetch={false}`): hovering is not reading.
3. **Read-only.** GET pages and routes only; nothing writes `chat`,
   `message`, `run` or `attachment`. The page shows the owner's selected
   branch, or with `?message=<id>` the branch through that message (its
   newest descendants, as `selectBranch` would pick them, computed by
   `readChatBranch` without writing), scrolled to and marked; switching
   versions sets that parameter. `selected_leaf_id` and `last_read_at` never
   change. An answer being written is shown as stored, with a note; there
   is no live stream, no composer and no handler (regenerate, approval,
   answers).
4. **Scoped by the URL's user.** Every function takes the `AdminContext`
   (`assertAdmin`); a chat, file or message is found only under the user in
   the path (`findOwnedChat`, `findServableAttachment` with the chat), and
   anything else is the ordinary not-found. The message components are
   shared with every user's screen, so the admin view hands them its file
   URLs through `AttachmentSourceProvider` (`message-parts.tsx`) instead of
   the components knowing admin routes. Files are served by the same code as
   the owner's route (`src/lib/attachments/serve.ts`) with
   `Cache-Control: private, no-store`.

The deep link for "this chat, at this message" is
`/admin/users/<userId>/chats/<chatId>?message=<messageId>`.

The view is in the admin's language, the conversation as stored. Its own
text (the read-only note, the list, the audit sentences) is in `admin`;
the shared message components' `readOnly` wording is in `chat`, which
ships with those components to everyone and names no admin route. The
run details route words statuses and errors in the requester's language
(`getRequestLocale`), like the route for an admin's own chats. Titles, message
text, notes, emails and model ids are stored data and never translated.

**Run details.** What happened behind a whole chat, for debugging
(`src/lib/ai/chat/run-details.ts`, drawn by `run-inspector.tsx`). An admin
opens them from the menu of a chat in their own sidebar, from the button at
the end of a row in a user's chat list, and from the read-only view. The
totals of the chat come first, then a row per turn, oldest first: every
version of an answer is a turn, the runs that continued an answer after an
approval or a question belong to its turn, and "Compact now" is its own.
A turn holds, in order:

- every model call, with its tokens, cost, latency and request id, naming the
  chat and summarizing included, and the transcription of a recording
  attached to its message (`model_call`, found through `transcription`);
- every tool call, once, as it ended: the web, memory, the user's own MCP
  servers (named by server and tool) and connected apps (named by action).
  Calls that were declined, left unanswered or never ran are there too, and
  a call counts as failed when its output says so: a user's server reported a
  failure, an action of a batch failed, or nobody knows whether it ran. A call
  that never ran has no time of its own (its row is written when the run
  ends), so it stands after the model call it came from, found from the order
  of the message's parts;
- paid requests to connected apps, by kind, from `tool_charge`. The provider's
  log is not kept, so which action sandbox code called is only in its code;
- that saved memories went along with the message, never what they say;
- the error that ended a run, with the provider's detail.

The wait for the user between two runs is left out of a turn's time. The
list carries what each call was about, not its input and output, which can
be hundreds of kilobytes: a row fetches its own when it opens
(`.../runs/tools/<callId>`). Questions and answers are read from the
message, the only place they are kept. The sidebar entry's label comes from
the server for admins only (`SidebarConversations`), and the panel's code
loads on the first opening.

**Feedback.** `/admin/feedback` (`src/lib/admin/feedback.ts`) lists every
rating, newest first: the thumb, the note, the user, the model that
answered (the served model of the rated message's latest run, else its
requested model) and when, with the up and down totals under the other
filters (rating, with a note, a name or email search, `?user=`). A rating
and its note are feedback the user addressed to the people running the
app, so reading them writes no audit row; nothing else of the conversation
is on that page (no title, no message text, no excerpt), and
`admin-content.test.ts` allows `feedback.ts` the `message_feedback` table
and nothing more. Each row is a link (`prefetch={false}`) to the deep link
above, so the answer itself is read in the audited chat view, which shows
the owner's ratings as the footer mark and a note under its answer
(`getAdminChat` returns the chat's ratings, all versions). The user page
links to `?user=<id>` with that account's counts. The chat view renders the
owner's components with `readOnly`: "The user stopped this response", and
the latest turn's pending approval or questions say they wait for the user,
with no controls (an older unanswered one keeps "Declined" / "Not
answered", which is what the model was told).

**Reports.** `/admin/reports` (`src/lib/admin/share-reports.ts`) lists the
chats whose public link somebody reported ("Sharing"), one entry per chat
and decision: the owner, each report's reason and note, and whether the
link is public, invited only, taken down or gone. It is the only place an
admin learns anything about a share, and only of a reported chat; there is
no list of shares and nobody's recipients. Reading it writes no audit row
(reports are addressed to the people running the app); "Open chat" is the
audited chat view at the message the reporter saw. Taking down, restoring
and dismissing are sudo, each in one transaction with its `admin_event`
(`share.take_down`, `share.restore`, `share.dismiss_reports`: chat and share
ids and counts, no title and no note). A takedown follows the rule for
mutations (never one's own link nor another admin's); a dismissal changes
nothing about the account, so only one's own live link is refused. The
navigation shows how many chats wait.

**Revenue.** `/admin/revenue` (`src/lib/admin/revenue.ts`, the arithmetic
in `revenue-math.ts`) shows the business: MRR and ARR, subscribers and
revenue per subscriber, net new MRR, subscriber and revenue churn,
free-to-paid conversion within 30 days, net and gross revenue retention,
gross margin after AI cost, credit pack sales, MRR over time with its
movements (new, expansion, reactivation, contraction, churn), the plans
with what their people cost a month, what is at risk (cancelling, payment
failing, changes due that lower MRR), and the conversion and retention
cohorts. Last come the answers people gave when they cancelled
(`cancellations.ts`; "Billing"), paged by `?cancellations=`. The overview
shows MRR and subscribers against 30 days ago, with a link to it.

The page covers a date range chosen beside its title: a preset (the last
30 or 90 days, 12 months (the default), year to date, all time) or any
days on a calendar, kept in the URL (`parseRevenueRange` and its inverse
in `filters.ts`) and resolved by `revenueWindow` (`revenue-math.ts`): whole
UTC days, never past now nor more than ten years back, drawn by day up to
45 days, by week up to 200, else by month. MRR and subscribers are at the
range's end against its start; movements, credit packs, revenue and AI
cost are over it; churn is a monthly rate whatever the range (lost ÷ the
average, scaled to 30 days). Free-to-paid is for the sign-ups whose first
30 days ended in the range, so every range has a final figure. The
cohort tables are by month, from the month the range begins in. What is at
risk is about now, so only a range that reaches today shows it. A boundary
takes the state just before it, so a month granted at midnight belongs to
the period it starts. It exists only when paid plans are on
(`billingEnabled`): otherwise the page is the ordinary 404 (the proxy,
then the page) and the navigation has no entry.

Who paid when is not a new record: it is the credit ledger's
`billing_allowance`, one row per paid month of a subscription, closed
early by a cancellation, a refund or a restarted period. Each month
carries `mrr_cents`, the plan's list price for a month (a yearly price
over twelve), and `interval`, frozen when the month is granted, so a later
price or plan change never rewrites history (months granted before the
columns existed fall back to today's list price and the subscription's
term). An upgrade in the course of a month raises `mrr_cents` and records
its first time and what came before (`upgraded_at`, `upgraded_from_*`), so
the month counts at the earlier price until then and the expansion is
dated on its day. MRR at an instant is the sum of the months in force then;
an open month counts until it is closed, which is how a renewal arriving
minutes late leaves no gap. A failed renewal (`past_due`) keeps the last
month counting while the provider retries the card: the subscriber is
churned only when it gives up, back-dated to the month's end (the usual
convention for dunning). Revenue earned is prorated up to a
month's end, never past it. Movements compare each subscriber's MRR at
each period's start: from nothing to something is new (first payment
ever) or reactivation, more or less is expansion or contraction, to
nothing is churn. Credit packs count at their list price
(`credit_pack_order.price_cents`, the pack's price times the units, set
when paid), less the refunded share. List prices are before tax and there
are no discounts, so they are what the business earns; the provider's
dashboard has the cash, fees and taxes. Free-to-paid counts non-admin
accounts by sign-up; the AI cost of each hour of use is counted on the
plan the user was on then (none: free; deleted accounts included). Every
figure reads this deployment's billing source only.

Deleting an account does not rewrite this history. A `BEFORE DELETE`
trigger on `user` (`drizzle/0028_revenue-archive.sql`) copies the
account's paid months, its pack sales and refunds, and when it signed up
into `revenue_archive_*` (`src/db/schema/revenue-archive.ts`) in the
deletion's transaction, under a new random id: no user id, email or
provider id, only dates, plans and list prices. An open month is closed at
the deletion. The figures read the archive with the live rows, so a
subscriber who leaves and deletes the account still counts as churn.

**The admin area is hidden.** `src/proxy.ts` asks `canEnterAdminArea`
(`session.ts`: the same lookup and predicate as `getCurrentSession`) for
every request to `/admin/*`. Anyone but an admin or a grantee without
two-factor is rewritten to `HIDDEN_NOT_FOUND_PATH`, a path no route
answers, so Next.js renders the ordinary not-found response in whatever
form was asked for (HTML, RSC, prefetch, server-action POST); the request
guard drops the headers Next.js adds to a rewrite, so the response is
byte for byte that of an unknown URL (`e2e/admin-hidden.spec.ts`). The
proxy is an extra layer: pages still call `requireAdmin()`, actions
`runAdminAction`, routes `withAdmin`, and data functions `assertAdmin`.

**Admin sudo is the password.** `runAdminAction` with `sudo` accepts only
`reauthenticatedAt` (set by `confirmPassword`) from the last 10 minutes
(`isPasswordConfirmed`); session age never counts, so neither a passkey
sign-in nor any other way of getting a new session skips it. Admin and user
server actions also require the app's exact `Origin` (Next.js's own check
lets a POST without one through). Passkeys need user verification
(`userVerification: "required"`, which makes SimpleWebAuthn refuse a
response without the UV flag), and `createSession` on passkey registration
is refused, so a session cannot be minted from another one.

**The admin UI** (`src/components/admin/`, pages in `src/app/[locale]/(admin)/admin/`)
is a separate shell (`AdminShell`) rendered only by the layout's gate for
an admin, so nothing of it (navigation, labels, the admin's name) is in the
static shell or in anyone else's page. Each page renders per request behind
its own `<Suspense>`; the fallback is a shapes-only skeleton wrapped in
`AdminFallback`, which draws nothing outside the admin shell (a non-admin
sees exactly the ordinary 404). Lists keep their state in the URL: the
server parses it (`parseAdminUserFilters`, `parseAdminEventFilters`,
`parseAdminFeedbackFilters`), the client writes it back with the inverse
(`adminUserFiltersToParams`, `adminEventFiltersToParams`,
`adminFeedbackFiltersToParams`) through `useAdminUrl`, which navigates in a
transition so the current rows stay on screen (dimmed, with the new
filters already shown via `useOptimistic`) until the next ones arrive.
Admin actions go through `useAdminSudo`: a `reauthenticate` answer opens the
shared password dialog, then the action is sent again. The account menu's
admin links are rendered by the server into a slot (`AdminMenuItems` in
`sidebar-slots.tsx`), never shipped to non-admins and hidden with CSS.
Admin pages import their client components normally: since the proxy
answers non-admins before any admin page renders, the only pages that
reference admin chunks are ones a non-admin never receives
(`e2e/admin-hidden.spec.ts` loads every page a normal user and a visitor
can open and checks that none of their scripts contains admin strings).

Admin figures are aggregated straight from `model_call` and `run` with
covering indexes (migration 0004). Measured on a seeded database of 100k
users, 560k turns and 2.5M model calls (1.7M of them in the last 30 days):
the user list sorted by a user column 40 to 60 ms, by turns or last active
about 250 ms, by spend 380 ms (all time) to 700 ms (30 days); the overview
about 0.9 s; the usage page about 1.9 s (one scan of 1.7M wide rows). Past
that volume, add a per-user daily usage rollup table (kept by a trigger on
`model_call`) and read the admin figures from it.

## Credits

Users see credits, never dollars (1 credit = $0.01 of marked-up price,
stored as integer micro-credits). The ledger is `credit_grant` (in) and
everything billed (out): `model_call.credit_micros` and
`tool_charge.credit_micros`, read together through the `charge` view. The
balance is their difference, recomputed on each read
(`src/lib/credits/balance.ts`).

- **Sign-up grant.** Issued by the first balance read of an account
  (`getCreditBalance`, which `startChatTurn` calls), with the amount
  configured then. No auth hook, so every sign-up method and every account
  that predates credits gets it. Once per mailbox, not per account: the
  same transaction claims the email in `signup_credit_claim` (key: an
  HMAC-SHA256 under `BETTER_AUTH_SECRET` of the address trimmed,
  lower-cased and without a `+tag`, `src/lib/credits/signup-claim.ts`;
  the address itself is not stored), which has no reference to `user` and
  so survives deleting the account. The first account of a mailbox gets
  the amount; a later one (re-created after deletion, a `+tag` variant)
  gets a `signup` row of 0 whose note says why, which the admin credits tab
  shows. The user row is locked for the check, so concurrent reads issue
  one row (the partial unique index on `(user_id) where kind = 'signup'`
  backs that up); two accounts of one mailbox race on the claim's primary
  key, and the second waits for the first's commit and gets 0. Rotating
  `BETTER_AUTH_SECRET` forgets every claim. Only `+tag` is folded: other
  aliases (Gmail's dots, a domain's catch-all) are separate mailboxes.
- **Charge.** `startModelCall` freezes the markup in force on the row. Each
  write of a call's cost (`recordResponseStart`, `completeModelCall`,
  `interruptModelCall`) writes `credit_micros` in the same UPDATE, computed
  from the row (`chargeMicros`), so a replay or repeat charges the same.
  `cost_nano_usd` stays what the provider reported; what is estimated goes
  to `estimated_cost_nano_usd`: the whole basis of an unpriced call (priced
  at the requested model, else the dearest offered model), the output of
  a stopped call at the served model's output rate, in
  `estimated_output_tokens`, or the input of a call stopped before the
  provider reported any (it may have read the whole prompt): estimated from
  the prompt (`estimatePromptTokens`, files by type and size), the part the
  chat's last answer left in the prompt cache at the cached rate
  (`unreportedInput`). The output estimate
  (`estimateStoppedOutputTokens`, `src/lib/credits/math.ts`) is the larger
  of the characters `CallMeter` saw streamed (text, reasoning and tool
  input; ASCII at 3.5 characters a token, every other code point a token)
  and the streaming time (from `message_start`, else the first output, to
  the cut, at `ESTIMATED_OUTPUT_TOKENS_PER_SECOND`, 60: thinking is
  requested `display: "summarized"`, so Anthropic bills thinking tokens
  that never stream), capped at the call's `max_tokens`. A call that timed
  out (`RUN_TIMEOUTS`) is timed to the last part it sent, not to the cut: a
  user does not pay for the silence, and what Anthropic may bill for
  thinking in it is the app's loss. Tune the rate
  against the Anthropic console. A completion write that fails is retried
  twice (100 ms, then 400 ms) before it is logged and given up, which
  leaves the call its input-side charge.
- **Enforcement.** `startChatTurn` refuses a non-admin at or below zero
  (`out-of-credits`, 402). Before each answer's model call,
  `waitForActiveRun(..., { needsCredits: true })` re-checks: a run whose
  owner ran out stops there with a `FatalError` whose message carries the
  `out-of-credits` kind (the model step never retries it), so the turn ends
  `failed` with that kind and the answer so far is saved. A tool request
  that costs something (`assertCanPay`, below) is refused the same way;
  a free one is not blocked, and the next model call stops the run.
- **Tool requests.** What tools pay providers for (a search API's
  per-request price) is priced in `TOOL_PRICES`
  (`src/lib/ai/tools/tool-prices.ts`, US dollars per 1,000 requests or
  pages; TinyFish is 0). A tool step calls `assertCanPay(context,
  operation)` before the request and `recordToolCharge(context, operation,
  units)` once the provider answered (`tool-charge-store.ts`), which writes
  one append-only `tool_charge` row: price per 1,000 and markup frozen,
  `cost_nano_usd` = units × price, rounded up to a whole nano-dollar,
  `credit_micros` by `chargeMicros` like a model call. One row per
  operation and step execution (`charge_key`): a repeat of the same
  execution writes nothing, a re-run step (which made its requests again)
  is charged again. Free requests are recorded too, at 0, so the admin's
  usage page counts them. A failed write is retried, then logged and given
  up (the request goes uncharged rather than being made twice). Tool
  charges count toward the balance, the run's and
  the message's cost and credits, and the admin's spend figures; tokens,
  model calls and the by-model table stay model calls only, and the
  usage page lists tools in their own table.
  Connected apps' calls are charged from Composio's log instead: see "What
  connections cost" under "Connections".
- **Overdraft.** Both checks only ask for a balance above zero, not for
  enough to pay the next call, so the balance can go below zero: each of
  the user's running turns (up to `MAX_CONCURRENT_RUNS_PER_USER`) may
  complete the model call it started after the balance is gone, plus the
  title call (charged, never blocked). One call is not small: on a long
  context with a large output it can cost more than a whole sign-up grant.
  A negative balance stops new turns and further model calls until credits
  are added.
- **Admins** are metered but never blocked: `startChatTurn` skips the check
  for `user.isAdmin` and records the decision as `run.credit_exempt`.
- **Dictation** is charged through the same ledger: one `model_call` row
  per session (purpose `dictation`, see "Dictation" below), whose
  `cost_nano_usd` is Soniox's list price for the measured session time.
- **Deleting a chat** keeps its `model_call` and `tool_charge` rows
  (`run_id` set null), so neither the credits used nor today's spend go
  back.
- **Deleting an account** keeps its `model_call` and `tool_charge` rows
  too (`user_id` set null): they hold usage, cost and timing, no message content, and are
  kept indefinitely like the rest of the spend record, so the global daily
  breaker and the admin usage totals still count a deleted account's spend
  (cycling accounts cannot reset them). The admin views group them as one
  "Deleted accounts" row. Its `credit_grant` rows go with it; its email's
  sign-up claim stays.

**What a user sees.** Credits only, never dollars, prices or token counts
(figures through `formatCredits`, fixed en-US):

- **Per answer.** `metadata.usage.creditMicros` travels like the cost: live
  from each model call's finish part (`providerMetadata.app.creditMicros`),
  final from the run's `chat` calls (`sumRunCalls(runId, "chat")`; the
  title's charge counts toward the balance, not the message), and added to
  an approval continuation's base. A user sees it as a quiet figure in the
  answer's action row (`MessageCredits`); an admin sees it in the usage
  popover next to the cost.
- **Context.** A user's composer meter shows a percentage only
  (`usage.contextPercent`); admins keep the token figures.
- **Balance.** The sidebar's credit meter (`SidebarCredits` in
  `sidebar-slots.tsx`, its own `<Suspense>`): the plan's name
  (`src/lib/credits/user-plan.ts`: the plan of the user's subscription,
  else "Free"; see "Billing") and micro-credit numbers. For a subscriber
  the figures are measured from the start of their month ("320 of 2,500
  credits used"), not from everything the account ever had. Where plans
  are sold, the Free plan's card ends in an "Upgrade" link. It warns from 80% used, says "Out
  of credits" at zero (the `out-of-credits` error says the same), and an
  admin's says "Not limited". One client store per app
  (`ChatAppProvider`'s `credits`, `src/lib/credits/balance-store.ts`) feeds
  every copy of the meter (sidebar, phone sheet) and refetches
  `GET /api/credits` when a turn ends here or in another tab (then once
  more 3 s later for the title's charge) and when the tab regains focus; it
  never polls.
- **Usage page.** `/settings/usage` (`getCreditUsage`,
  `src/lib/credits/usage.ts`) shows a user what their credits paid for over
  the last 30 days: a bar per calendar day in their time zone (the `tz`
  cookie, canonical IANA names only, since Postgres reads a bare offset with
  the opposite sign; else UTC) and the chats that used them, largest first,
  ten by name and the rest as one row. It reads the `charge` view, whose
  `purpose` column (the model call's, `chat` for a tool request) tells a
  dictation session from a deleted chat's charges: both have no run, and
  each is its own row. Credits only, read per request, filtered by the
  session user; a chat's title is the owner's own.

## Billing

Paid plans through Creem (a merchant of record: it takes the payment,
handles tax and sends the receipts). Three plans, monthly or yearly, each
a monthly allowance of credits, and credit packs a subscriber can buy
once when a month runs short; the code is `src/lib/billing/`. Optional:
without `CREEM_API_KEY` (or `CREEM_MOCK=true`) there is no billing page
and everyone is on the Free plan.

| Plan | Monthly | Yearly | Credits a month |
| ---- | ------- | ------ | --------------- |
| Plus | $20     | $200   | 2,000           |
| Pro  | $100    | $1,000 | 10,000          |
| Max  | $200    | $2,000 | 20,000          |

Yearly is ten months' price. The table is `plans.ts`, the only place a
price is written; `pnpm billing:provision` creates the six products in the
store the key belongs to, keyed by `external_id` (`plus-monthly` …).

### The idea: the provider is the truth, a webhook is a hint

A subscription changes at Creem, not here: a renewal, a failed card, a
cancellation in its portal. We hear of it by webhook, but a webhook is the
least reliable thing in the system. Observed against the test store:
`subscription.paid` arrives before `checkout.completed`, `subscription.active`
is not sent for a new subscription at all, the same event is retried with
the same id while a manual resend has a new one, retries stop after 24
hours, and the signature covers no timestamp.

So no event is believed. Every path that learns something might have
changed does the same thing: fetch the subscription from Creem and write
what it says (`syncSubscription` → `applySnapshot`, `sync.ts`).

```
webhook ──► verify signature ──► billing_event (unique on event id) ──► 200
                                        │
checkout return ──┐                     ▼
user's action ────┼──► syncSubscription(id): fetch from Creem
daily sweep ──────┘         │
                            ▼
              one transaction, under the user's row lock:
              write billing_subscription  +  settle the credit ledger
```

- **Duplicates and replays** change nothing: the event id is unique, and
  an event that is worked on twice fetches the same truth twice.
- **Out of order**: the fetch is of the present, whatever order the events
  came in. Two fetches racing each other are ordered by `synced_at` (the
  database's clock when each was started): the older one is dropped.
- **A lost webhook** is corrected by the daily sweep
  (`sweepSubscriptions`), which reads every subscription from Creem
  through the same path. Until then nothing is granted that was not paid
  for: credits follow the stored paid period, which ends by itself. The
  one that matters most to a subscriber, a renewal, does not wait for the
  sweep: a subscription whose paid period has ended is asked about every
  ten minutes until Creem's answer moves it on
  (`syncOverdueSubscriptions`).
- **Creem down**: nothing at request time asks Creem. A subscriber keeps
  their plan and credits from the stored row; only checkout, plan changes
  and the portal need Creem, and say so when it is away.
- **Our server down mid-event**: the event is stored before it is worked
  on. `billing-work` (every minute) picks up what is `pending`, with a
  growing delay, up to `EVENT_MAX_ATTEMPTS`.

### Data

- `billing_subscription`: our copy of a subscription. Status as Creem
  spells it, the paid period, the plan (from the product's `external_id`),
  a change waiting for the period's end, and `allowance_due_at`. One live
  row per user (a partial unique index).
- `billing_allowance`: one row per month of a paid period.
- `billing_event`: the webhook inbox. No payload: only the event's id and
  type and the subscription it is about.
- `credit_grant` gains three kinds, all written by `allowance.ts` only:
  `subscription`, `subscription_topup`, `subscription_expiry`.
- `credit_pack_order`: one row per credit pack checkout, and two more
  kinds written by `packs-store.ts` only: `credit_pack`, `credit_pack_refund`
  ("Credit packs" below).
- `plan_cancellation`: why someone cancelled, when they said ("Why people
  cancel" below). Ours alone: nothing of it comes from Creem or goes there.

### Credits: a month at a time, nothing rolls over

A plan's credits are a monthly allowance. A yearly subscriber gets theirs
month by month too (twelve rows for one paid period), which bounds what a
refund can leave behind. The balance stays what it always was, the sum of
`credit_grant` minus the sum of charges; expiry is just another appended
row.

```
month begins   subscription          +2,000
               (an upgrade)          +4,000   subscription_topup, for the time left
month ends     subscription_expiry   −1,500   what was not used
```

To know what was not used without attributing every charge to a grant,
the first grant of a month records two numbers on its `billing_allowance`
row: the user's balance just before it (`base_micros`) and their total
usage at that moment (`used_before_micros`). Usage since then is drawn
from the month's credits first, so credits that do not expire (sign-up,
an admin's) are spent last:

```
unused = clamp(granted + min(base, 0) − (used_now − used_before), 0, granted)
```

A debt brought into the month (`base < 0`) is paid first. The rules are
pure functions in `state.ts`, tested on their own; `allowance.ts` applies
them.

`settleAllowance` derives everything from the stored subscription and the
time: close the months that are over, then grant or top up the month in
force if it is paid. It never asks which webhook arrived, so it gives the
same ledger run twice, late or in any order. It runs in the transaction
that writes the subscription, when a balance read finds a month due
(`getCreditBalance`, so a turn is never allowed or refused on a stale
balance), and from the scheduler for users who are not looking.

- **Renewal without a gap.** The last month of a period that should renew
  stays open for an hour after the period's end (`RENEWAL_GRACE_MS`). The
  renewal, which arrives seconds later, closes it and grants the next in
  one transaction. If the payment fails instead, the month closes as soon
  as that is known.
- **A period that has not begun by our clock** (Creem's runs slightly
  ahead, or announces a renewal early) is granted when it begins:
  `allowance_due_at` is set to its start.
- **Upgrade.** Creem keeps the paid period and charges the prorated
  difference; the month is topped up with the plans' difference for the
  time left, once (the row remembers the plan it was raised to).
- **A restarted period.** Monthly to yearly makes Creem start a new period
  at once and refund the unused time of the old one. The old month is
  closed, and what was used beyond the share of it that had passed is
  carried into the new period's first grant (`carry_micros`), so nobody
  gets a second full month for the price of a few days.
- **Refund.** A full refund of the period in force shows on the
  subscription as its last payment being `refunded`: the month's unused
  credits are taken back and no more are granted in that period. Read from
  the subscription, not from `refund.created`, which Creem also sends for
  the unused time of a restarted period.
- **Dispute.** The subscription is ended at Creem at once (charging a
  disputed card again only adds disputes), which closes its month.

### Buying, changing, ending

- **Checkout.** `startCheckoutAction` makes a hosted checkout for the
  plan's product with `metadata.userId` (the session's), and the browser
  goes there. Back on `/settings/billing?checkout_id=…` the page asks the
  server about that checkout (`confirmCheckoutAction`): it is fetched from
  Creem, must be this user's, and its subscription is synced on the spot,
  so the plan is there without waiting for the webhook. The return URL
  itself proves nothing and is never trusted.
- **One subscription per user.** Someone with a plan changes it instead of
  buying another. Two checkouts paid side by side would make two
  subscriptions at Creem: the second is refunded and ended when it is
  synced.
- **Changing plan.** An upgrade (the plan does not go down, the term does
  not get shorter) is sent now. Anything else waits on the row and is sent
  with no proration in the last hour before the renewal
  (`applyDuePendingChanges`, checked against a fresh snapshot, never in
  the final five minutes): Creem restarts the period and charges at once
  on a change of interval, so a change that landed after the renewal would
  charge twice. A change that misses its window (the server was down for
  that hour) stays on the row and goes out before the next renewal.
- **Cancelling** is at the period's end and can be resumed until then. A
  plan whose payment failed ends at once: it has nothing left to run.
- **Why people cancel.** The cancel dialog offers a few options and a text
  field, all optional. The answer is saved (`saveCancelAnswer`) after Creem
  took the cancellation, so there is none for one that failed, and a
  failure to save is a log line and nothing else. There is one row per
  cancellation: sent again, it replaces the answer (and sends no second
  event); resumed, the row gets `resumed_at` in the transaction that writes
  the subscription, whoever resumed it, and stays (almost leaving is worth
  knowing about); cancelled once more, that cancellation has its own row or
  none. Deleting the account deletes them. The options also go to analytics as `cancel_reason_given`;
  the text goes nowhere but the table, and is masked in session recordings.
  Admins read both at the end of `/admin/revenue`, over its date range.
- **Card and invoices** are Creem's portal, opened with a link made for
  that click. We build no payment form.
- **Deleting an account** ends the subscription at Creem first; if Creem
  cannot be reached the account is not deleted. **A ban** for good (or
  past the period's end) sets the subscription to end with its period.

### Credit packs

| Pack            | Price | Credits |
| --------------- | ----- | ------- |
| `credits-1000`  | $10   | 1,000   |
| `credits-5000`  | $50   | 5,000   |
| `credits-10000` | $100  | 10,000  |

A one-time purchase of credits that never expire, for a subscriber who
runs out in the middle of a month (`packs.ts` is the table; the products
are one-time ones, `billing_type: onetime`, made by `pnpm
billing:provision`). The same rate as the plans, so nobody is better off
not subscribing.

- **Who.** Only a subscriber whose plan is paid (`active`, `trialing`,
  `scheduled_cancel`): someone without a plan subscribes, one whose card
  failed fixes it first. One rule, `packRefusal`, decides it: enforced by
  `startPackCheckout` on the server;
  the billing page shows the "Buy credits" card, the meter its "Buy
  credits" link (once credits run low) and the chat's out-of-credits block
  its link only to such a user (`getUserPlan`'s `offer`: `upgrade` on the
  Free plan, `buy-credits` on a paid one, nothing for admins). Credits
  bought stay when the plan ends.
- **Granting.** Making the checkout writes a `credit_pack_order` row
  (pending). The pack is granted from the checkout and its payment
  fetched from Creem, never from a webhook's body: the checkout
  `completed`, its order `paid`, its product a pack, its user ours
  (`syncPackCheckout`). In one transaction under the user's lock the row
  becomes `paid` and one `credit_pack` grant is appended (a partial unique
  index refuses a second). Who asks does not matter: the buyer's return
  (`?purchase=credits&checkout_id=…`, polled like a plan's; it says
  "credits added" only for a pack just paid and not refunded), the
  `checkout.completed` webhook (stored with its `checkout_id`), or the
  scheduler, which asks about an open checkout with a growing delay for a
  day (`checkDuePackOrders`), so a lost webhook and a closed tab still
  grant. It watches a user's three newest open checkouts; opening more
  stops watching the oldest (a webhook or the return still grants them).
  After a day the row is `abandoned`; a payment heard of later still
  grants. Nothing about a checkout is judged before it is paid, and a
  paid one whose product arrives as a bare id is asked about again, never
  ignored. A paid checkout we have no row for (the row's write failed
  after the checkout was made) is taken from `metadata.userId`, which only
  our checkout sets; one for an account deleted meanwhile is logged for a
  person to refund. A retired pack stays in `LEGACY_PACKS` (the column is
  not constrained to today's ids), so its open checkouts still grant.
- **Refunds.** Creem leaves the order `paid` after a refund; the payment
  (its transaction, `GET /v1/transactions`) says `refunded` and how much.
  The share refunded of what was paid is taken back as `credit_pack_refund`
  rows (negative), appending only the difference to what was taken back
  already, never more in total than the grant. The balance may go below
  zero if the credits were spent: a debt like any overdraft. The
  `refund.created` webhook carries the checkout; if the payment does not
  show the refund yet (Creem updates it a moment later), the event is
  tried again. The daily sweep reads the payments of packs paid in the
  last 180 days again, least recently checked first (`refund_checked_at`,
  up to 5,000 a day), so a lost refund webhook is corrected within a day
  for any store that size. A dispute is logged for a person to decide.
- **Spending order.** A month's plan credits are drawn first and what is
  left of them expires (`unusedMicros`); a pack's credits are not part of
  a month, so they are drawn last and never expire. A subscriber's meter
  counts them in what they have this month. A month's expiry never takes
  more than the user holds (`expiryMicros`): a pack refunded in a later
  month than its credits were spent already took them back, and must not
  be charged again.

### The mock, and time

`CREEM_MOCK=true` swaps the client for an in-process fake with the rules
observed at Creem (a change within an interval keeps the period, a change
of interval restarts it, only an active subscription can be changed). Its
checkout is `/settings/billing/mock-checkout`, and it delivers its own
webhooks, signed, through the real `acceptWebhook`. Creem has no test
clock, and neither does the mock: `integration/billing.test.ts` passes the
time into `applySnapshot` and the settle pass (a year of months, month by
month), and `/api/billing/mock` moves a subscription one step (a renewal,
a failed payment, a refund) for e2e.

### Checking it against Creem

- `pnpm billing:drift` reads every subscription through Creem's own CLI
  (not our client, so it does not share our reading of the API), compares
  it with the database, checks the ledger's own rules (one grant per
  month, grants add up, expiries match), and exits 1 on any difference.
- `CREEM_LIVE=1 pnpm test:integration integration/creem-live.test.ts`
  (a test key) is the tripwire for Creem's shapes, which were recorded from
  the test API into `test-fixtures/creem/`.

## Connections

Users connect outside apps (Google Docs, Gmail, Slack …) and the model
works in them. Composio holds the credentials and runs the calls; the app
never sees a token. The feature is off without `COMPOSIO_API_KEY` (or
`COMPOSIO_MOCK=true`): then the model is given neither the tools
(`activeTools`) nor the prompt paragraph, and `/connections` is a 404.
Connections are the one optional feature with tools: its tools are
listed under it in `OPTIONAL_TOOLS` (`schemas.ts`) and its paragraph in
`FEATURE_PROMPTS` (`system-prompt.ts`); `startChatTurn` decides it per
turn (`ChatTurnInput.connections`) and `activeToolNames` /
`systemInstructions` build the run's tool list and prompt from that, so
each variant is stable for the prompt cache and for replays. The proxy
answers its pages with the ordinary 404 when it is off
(`/connections/mock-authorize` unless the mock is on).
Rules for changing it are in AGENTS.md ("Connections").

**In a turn.** The model has six of Composio's meta tools, declared
statically under Composio's own names (its answers tell the model to call
them by name). Each `execute` is a step that forwards the call to the
chat's Composio session, created for the run's owner on first use
(`connection_session`; remote workbench on, Instant and connection removal
off; a session from before the workbench was on gets it on its first
sandbox call):

1. `COMPOSIO_SEARCH_TOOLS` finds tools for the task and says which apps are
   connected.
2. `COMPOSIO_MANAGE_CONNECTIONS` checks or starts a connection. Its output
   is rebuilt by us (`ManageConnectionsOutput`: app, name, logo, status)
   with no link in it: Composio's links expire in ten minutes and a stored
   message is replayed for good. On the latest answer the apps to connect
   wait in the **composer's tray** (`ConnectTray`: one line with one
   button for a single app, a row per app for more; the message shows one
   waiting line). Connect asks `POST /api/connections/link` for a fresh
   link and opens it in a new tab. Composio's hosted page handles OAuth or collects a key,
   then sends the tab to `/connections/callback`, which checks on the
   server that the returned account is the signed-in user's and active
   before saying so, and tells other tabs over a `BroadcastChannel`. The
   hosted page connects whoever opens the link to the account it was made
   for, so the callback address names who asked for it, signed
   (`link-owner.ts`); opened by anyone else, or signed out, the connection
   just made is deleted at Composio (`removeForeignAccount`). Someone who
   closes the page before it returns is not covered. The
   tray re-reads the status (`GET /api/connections/status`); once every
   app is connected the message's line says so and the tray offers
   "Continue", one button for every app the answer asked for, which sends
   a short message for the user.
3. `COMPOSIO_GET_TOOL_SCHEMAS` loads full input schemas when the search
   returned references.
4. `COMPOSIO_MULTI_EXECUTE_TOOL` runs up to 50 app tools. Its result is cut
   to `MAX_CONNECTION_TOOL_OUTPUT_CHARS` (60,000) with a note for the model
   when longer.
5. `COMPOSIO_REMOTE_WORKBENCH` (Python) and `COMPOSIO_REMOTE_BASH_TOOL` run
   the model's code in Composio's sandbox, one per session. **Code there can
   act through the user's connections** (`run_composio_tool`,
   `proxy_execute`), so one approval covers everything a script does: the
   request shows the whole code with characters a browser would not draw
   written out (`visibleCode`), both always ask in `ask` mode, and each call
   runs at most once (`sandboxOnce`).

**What connections cost** (`src/lib/connections/metering.ts`). Composio
bills each app call that succeeded, and the tokens of models it runs for
sandbox code; its meta tools and failed calls are free. Both are charged in
credits from the first call, not only past the plan's included calls, so a
user's price never depends on what others used that month. The price per app
is in `connection-prices.ts` and `TOOL_PRICES`.

A tool's result cannot say what to charge (a script's app calls are
nowhere in it), so the one source is Composio's execution log of the chat's
session. Each billed entry becomes a `tool_charge` row unique on the log id,
which makes a read safe to repeat, to overlap and to run twice at once. It
is charged page by page, so a long log cut short keeps what was read.
Model tokens come only as the session's total; a lock per session charges
the difference once. A deletion takes the account, the run and then the
meter's row, so charging takes them in that order too (`holdOwners`). `connection_meter` holds how
far each session was read, and outlives the chat and the account. A session
is read:

1. before its next app or sandbox call (`beforeAppCalls`), followed by the
   credit check, so a turn cannot run batch after batch on a stale balance.
   If Composio's log cannot be read the call still runs, and is charged
   later. A re-run step that only returns its recorded result skips this;
2. when the answer ends (`buildRunEnd`), so its figures include the calls;
   it waits at most `METER_WAIT_MS` and never fails the answer;
3. by the scheduler (`connections-metering`, every minute), a few minutes
   after the last call, for whatever those missed (a stopped answer, a dead
   server, an outage at Composio), and hourly for a day after sandbox use,
   since code can keep running there. A session that cannot be read is tried
   again after a growing wait, and given up, with an error logged, after
   seven days.

The admin's cost figures use the same prices, so they read higher than
Composio's invoice while its included calls last.

What the scheduler finds late is in the balance and the run's totals, not in
the credits already shown under the answer.

**Files the model makes** (`saveFile`, `save-file-store.ts`). The sandbox can
only upload to Composio (`upload_local_file`): a public link that dies within
a day, on a host the CSP does not allow. `saveFile` takes that link, and our
server fetches the file (only a link this chat's own sandbox printed, one
redirect, to Composio's storage only, 20 MB), checks it like an upload
(`processAttachment`) and stores it as an attachment of the answer. So the
owner's, the shared chat's and the admin's routes, the quota and deletion are
those of every attachment. No approval: it only enters the user's own chat.
The output holds the Markdown the model puts in its answer, where it belongs:
`![…](/api/attachments/<id>)` for an image (Streamdown draws it), a link for
any other file, shown as a download chip on a line of its own
(`answer-markdown.tsx`). The call itself is a quiet row ("Saved
1 file", which opens to its name). A shared
chat's text carries the share's address instead (`replaceAttachmentUrls`):
images load, other files are a name. Exports name files, never link them.
At most `MAX_SAVED_FILES_PER_RUN` a run.

**Permission mode.** Each user has one (`user_setting`): `ask` (default)
or `bypass`, chosen in the composer's model picker (under Effort) or
under Settings → Permissions. `startChatTurn` reads it from Postgres and fixes it for the
run. The agent's `toolApproval` (`chatToolApproval`, in workflow context)
decides per call: in `ask`, `sendNoteToSelf`, `requestApproval` and the two
sandbox tools always ask, and a multi-execute asks when its batch holds a tool Composio does not
tag read-only (`classifyTools`, a recorded step, cached in
`connection_tool` for a week; unknown tools count as writes); in `bypass`
nothing asks. A call that asked is run only by the user's answer to the
signed request, whatever the mode is by then.

**At most once.** A multi-execute with a write claims
`COMPOSIO_MULTI_EXECUTE_TOOL:<tool call id>` in `tool_effect` before
calling Composio and records the result after. A repeat finds `done` and
returns it; a repeat that finds `started` (the process died mid-call) does
not run again and tells the model the outcome is unknown. A timeout is not
retried either.

**The catalogue page** (`/connections`) reads our copy of Composio's
catalogue (`connection_toolkit`: about 2,300 rows, synced daily by the
scheduler and on first use, about 4 seconds), so search and numbered pages
are SQL and a search never waits on Composio. It lists what a user can
connect with no operator setup: Composio-managed OAuth, and apps whose
hosted page collects a key or registers dynamically. An OAuth app with no
managed client is left out; an auth config of your own for one is not
picked up yet (`authKindOf` reads only the catalogue).
The user's statuses come from one accounts lookup per request. Connect is
a same-tab trip through the hosted page and back; Disconnect deletes the
user's accounts for that app at Composio.

**Whose account.** Composio authorises our project key, not a user: the
key can read or delete any user's account. Every account the app touches
is therefore listed for the session user and carries their id
(`ownAccounts`), nothing takes an account id from a caller, and deleting
an account here deletes the user's accounts there.

**Mock.** `COMPOSIO_MOCK=true` swaps the one seam (`getBackend()`) for a
scripted in-process fake with a 30-app catalogue and a stand-in sign-in
page (`/connections/mock-authorize`, a 404 otherwise). Its rows carry
`source = 'mock'`, so tests on a developer's database leave the real
catalogue alone.

## Custom MCP servers

Users add any remote MCP server by its address and the assistant uses its
tools (`src/lib/mcp/`). It needs nothing from the operator and does not
depend on connections. Rules for changing it are in AGENTS.md ("Custom MCP
servers").

**The protocol.** The official client (`@modelcontextprotocol/client`)
speaks both generations. The current one (2026-07-28) has no handshake or
session: every request stands on its own, and a server that needs something
from the user ends the request with `input_required` and is called again with
the answer. Most servers still speak an older one (2025-11-25 and before:
`initialize`, a session, requests from the server on the open stream), and a
few the first transport (HTTP+SSE). `connection.ts` tries them in that order
and remembers what answered (`mcp_server.transport`, `protocol`). A
connection lives for one piece of work; nothing is kept open between.

**How the model finds and calls tools.** A user's servers cannot be in the
tool list: it is the cached prefix, thinking blocks are bound to it, and runs
replay against it, while a server changes its tools whenever it likes. So
there are three static tools, offered while the user has a server switched
on (`ChatTurnInput.servers`):

1. `findServerTools` searches the lists we keep (`mcp_server.catalogue`) and
   returns the best few tools with their schemas. The lists are read
   again when they are older than the server's `ttlMs` (between a minute and
   a day; ten minutes when it does not say), when a tool is missing, and
   after a call the server refused as malformed.
2. `callServerTool` calls one, and `readServerResource` reads a resource.

What a server returns is ordinary tool output in the message, so later turns
send the same bytes. Images and files become attachments of the answer.

**A call, step by step** (`mcp-call.ts`, `calls.ts`). The tool is workflow
code around steps, because a call can outlive any request:

- `startCall` finds the tool, checks the permission again, connects, claims
  the call (`tool_effect`) and sends it. How it ends is told apart with
  care, because "failed" invites the model to try again: only a refusal by
  the server, or a request that never got a connection, is `failed`
  (`McpError.notRun`). A 5xx (a gateway's timeout included), a cut
  connection, a deadline and an answer too large to read are `unknown`.
- The server asks the user something: its questions go into `mcp_call`, the
  run sleeps on a hook, the browser (which reads `/api/mcp/calls` while a call
  runs) shows them in the composer's tray, `answerRequest` checks and seals
  the answer and wakes the run, and `resumeCall` calls again with it. Ten
  minutes without an answer count as "cancel". An older server asks on the
  open connection instead: the step itself waits, five minutes at most and
  for two questions of a user at a time, because it holds a worker. Or it
  refuses until the user has opened a page (error -32042), which becomes
  the same question. `patience.ts` is the clock of a request: news extends
  it, up to a total, and it stands still while a question waits.
- A user has at most six calls going, waiting ones included.
- The server turns the call into a task (the tasks extension): the run
  sleeps between `tasks/get` calls, for up to 15 minutes and ten questions. What
  the user answers a task goes with the next look at it, again if it was
  lost. A task is `failed` only when the server says so: one that cannot be
  reached, or took too long, is `unknown`.
- Stop closes the request (which cancels it), or cancels the task.

**Approval.** A server's hint that a tool only reads is a claim by whoever
runs it. In `ask` every call asks, until the user switches a tool to run
without asking, in the request or on the server's page. That rule holds the
fingerprint of the tool as it was on the screen: a server that later changes
the tool's description, schemas or claims is asked about again. "Always
allow all" on that page writes the same rule for each tool shown, so a tool
the server adds later asks. The request
shows every value the call sends, nested ones too, uncut and unmasked, with
invisible characters spelled out (`server-arguments.tsx`): what it left out
is what a planted instruction would hide. A resource runs unasked
only when the server listed exactly that uri: any other is text the model
wrote, and could carry the conversation out.

**The network.** `guarded-fetch.ts` is the one way out. It accepts https
only, and gives the socket a `lookup` that refuses a name unless all its
addresses are public and then connects to those very addresses, so there is
no moment between the check and the connection in which DNS can change. Names go
to a resolver of our own with short limits: `dns.lookup` runs in the few
threads the whole process shares, and a domain whose servers never answer
would hold them. What a server sends is counted before the SDK sees it
(`inbound.ts`): a few requests per connection (each costs us one back), and
no tool with a schema too deep or too large to walk.
Redirects are not followed there; the SDK follows one only within the same
origin, through the same function. OAuth discovery, registration and tokens
take the same path with smaller limits. Every request has a deadline and a
size limit counted after decompression, and reading a server's lists has one
deadline and one budget for all of its pages.

**What a server speaks** is remembered (`mcp_server.protocol`), so a call to a
server of the current protocol is one request. Reading its lists always asks
again, and an answer that is not the protocol forgets it.

**Signing in** (`oauth.ts`, `sign-in.ts`). When a server answers 401, the
page offers to sign in. The SDK does discovery (protected resource metadata,
then OAuth or OpenID metadata), PKCE, resource indicators and the issuer
checks. Our client is, in order: the id the user registered there; our
metadata document's address (`/api/mcp/client-metadata`, where the
authorization server reads clients from their address and we are on https);
dynamic registration. If none works the page asks for a client id. A client id
and secret can also sign in alone (client credentials). DPoP is used where
the authorization server offers it. A server that later asks for more
permissions (`insufficient_scope`) sends the user back with the old and new
ones together, and stays "sign in" until they do. A refresh token works once,
so one process at a time refreshes a server's (`refreshing_until`, a lease),
and what it got is stored only over the version it started from: a sign-out
in between stands. Signing out and removing a server revoke the token where
the authorization server takes that; deleting the account only deletes it.

**Secrets at rest** are AES-256-GCM under a key derived from
`BETTER_AUTH_SECRET`, bound to their row and field. Rotating that secret
means users sign in at their servers, and type their headers, again.

**What is left out**, and why: stdio servers (they would run a user's
command on our machine); sampling, roots and logging (deprecated by the
specification, and sampling would let a server spend the user's credits);
`subscriptions/listen` (a stream held open per user and server; the lists'
age and errors do its work); MCP Apps (a server's own HTML needs an origin of
its own); skills (still in beta, and instructions to follow need an approval
of their own); events (nothing runs here while the user is away); a server's
icons (third-party images in the page). The model is told about an image but
does not see it. A server that asks the user something in the middle of
reading a resource or filling in a prompt gets an error: only calls wait.

## Memory

A user's saved memories (`src/lib/memory/`, `memory` table): short, lasting
facts and preferences ("Works in Go", "Prefers short answers") that the
assistant reads in new chats. One row per entry; `ref` is the six-character
id the model and the page use.

**Reading.** The model never reads the table. When a turn adds a user
message, `startChatTurn` (if memory is on for the user) lists the entries
and builds the snapshot text (`snapshot.ts`):

```
<saved_memories>
[k3f9a2] Works as a backend engineer, mostly in Go.
</saved_memories>
```

and stores it as the first part of the new user message (`data-memory`),
but only when it differs from the last snapshot in the branch (the first
time: only when there is an entry). The model keeps reading the earlier
snapshot in its history otherwise, so an unchanged memory costs nothing per
turn; after an edit or deletion the next message carries the new text (or
`(none)`). `history.ts` turns the part into a text part with exactly its
stored bytes. Approvals, answers and regenerations add no user message and
no snapshot. The UI renders nothing of the part; a client can never send
one (`request.ts` drops `data-*` parts).

**Why not the system prompt.** The system prompt and the tool list are the
cached prefix, and every thinking block's signature binds them: putting a
user's entries there would change the prefix with every edit, cost each
conversation its prompt cache and its earlier thinking (`thinking-binding.ts`),
and make a replayed run read a different memory than it did. A snapshot in a
stored message is part of the history, replays byte for byte, and changes
nothing before it. The system prompt has only a fixed paragraph telling the
model what the block is and when to save (`FEATURE_PROMPTS.memory`).

**Writing.** Two tools, `saveMemory` (`content`, optional `replaces`) and
`deleteMemory` (`id`), and the settings page's actions
(`src/lib/memory/actions.ts`). All go through `store.ts`: one transaction
that takes a per-user advisory lock, checks the caps, writes, and for a
tool call records the result in `tool_effect` (so a step that runs twice
changes memory once). Caps (`limits.ts`): 500 characters an entry (code
points, after whitespace is collapsed to one line), 100 entries, and 2000
estimated tokens in total (ASCII at 3.5 characters a token, any other code
point one). Saving text the user already has returns the existing entry;
replacing keeps the entry's place. A refusal carries a code for the page
and an English sentence the tool returns to the model.

**Approval.** In `ask` mode a memory tool call asks when the conversation
holds outside content: a web or connection tool's result, an attachment, or
a compaction summary, which may carry either (`hasOutsideContent` in `approval.ts`, over the run's messages so far, so
"search, then save" in one run asks too). Without it the call runs and the
message shows one collapsed line; opened, the entry and a "Manage" link. In `bypass`
nothing asks. The forget request shows the entry's text from the server for
the viewer's own ref (`readMemoryAction`), not the model's words.

**The switch.** `user_setting.memory_enabled` (default on) is read once per
turn into `ChatTurnInput.memory`: off means no tools, no prompt paragraph
and no snapshot for that turn. Entries stay until the user deletes them.

**The page** (`/settings/memory`): one card with the switch, an add field,
the entries newest first (edit in place, delete with Undo) and "Delete
all". Fullness shows only from 90%.

## Attachments

A file is checked and turned into what the model reads once, when it is
uploaded (`POST /api/attachments`, `src/lib/attachments/process.ts`). The
stored object (`storage_key`, `media_type`, `byte_size`, `content_hash`) is
what the model is sent on every turn, byte for byte; nothing converts or
reads a file again later. Two conversions of the same document give
different bytes, and the prompt cache only holds for equal bytes, so the
result is stored and its SHA-256 is checked each time it is loaded
(`loadAttachmentForModel`).

| Upload                           | Identified by                                                      | The model reads                                                     | The download returns                                           |
| -------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------- | -------------------------------------------------------------- |
| JPEG, PNG, GIF, WebP             | Signature; sharp must decode the same format                       | WebP, at most 2576 px and 5 MB, first frame only                    | That WebP (shown inline). The upload is not kept               |
| PDF                              | `%PDF-` and structural checks; pages counted by the converter      | The PDF as uploaded                                                 | The same object                                                |
| Word (.docx), PowerPoint (.pptx) | ZIP holding the format's main part (`sniff.ts`, `zip.ts`)          | A PDF made by the document converter                                | The upload                                                     |
| Excel (.xlsx)                    | ZIP holding a workbook                                             | Text: one CSV block per sheet (`spreadsheet.ts`)                    | The upload                                                     |
| Text (CSV, JSON, HTML, code…)    | The name's extension, and content that decodes as text (`text.ts`) | UTF-8 text, cut at a line to `MAX_TEXT_BYTES` with a line saying so | The upload when the text differs from it, else the same object |
| Audio and video                  | Signature (`recording.ts`)                                         | Its transcript as text ("Recordings" below)                         | The upload                                                     |

- **Detection** is from the bytes (`detectFileType`). The client's media
  type is never read, and the filename only chooses among the text formats,
  which have no signature: a name never makes binary content acceptable.
  Old Office files (.doc, .xls, .ppt) and password-protected Office files
  (an OLE container; the password-protected kind holds an
  `EncryptedPackage`) are refused here, with their own sentences.
- **Text formats.** CSV, TSV, Markdown, JSON, HTML, XML, YAML and plain text
  have a type and a label of their own (`DOCUMENT_TYPES`). Logs, settings and
  code are taken by extension (`PLAIN_TEXT_EXTENSIONS`) and are plain text
  from then on: `main.py` is stored as `main.py.txt`. HTML and XML are served
  as `text/plain` on top of the download rules below, so a browser has no page
  to run. SVG is refused.
- **The converter** (Gotenberg 9.13.1, LibreOffice behind HTTP;
  `converter.ts`) converts Word and PowerPoint to PDF and counts the pages
  of every PDF the model will read, uploaded or converted. It does not
  validate its input (random bytes named `.docx` come back as a PDF), so
  detection is the only gate, and what it returns is checked like an
  upload. It gets a fixed file name, never the user's. Its answers: 400 for
  a file it cannot read (the text names a password-protected one), 429 when
  its queue is full, 503 "The request exceeded the time limit" past its
  `--api-timeout`, 422 when LibreOffice runs out of memory.
- **Excel is read by the app**, not converted: a streaming reader over the
  ZIP entries with a SAX parser, bounded in output, shared strings, time
  (`SPREADSHEET_READ_TIMEOUT_MS`) and part size, so a workbook that unpacks
  to gigabytes costs no more than one that does not.
- **Originals.** Documents keep the upload as a second object
  (`original_key`, `original_byte_size`), which is what the download
  returns. Images never do: re-encoding them is what strips their EXIF, GPS
  and anything appended. The quota counts both objects.
- **Downloads** (`/api/attachments/<id>`) are served from our origin with a
  type we chose, `nosniff`, a sandboxing CSP, and `Content-Disposition:
  attachment` for everything but our own WebP images
  (`src/lib/attachments/serve.ts`). An admin reading the chat gets the same
  response from `/api/admin/users/<id>/chats/<chatId>/attachments/<id>`
  (only that user's file, linked to that chat, recorded as a `chat.view`),
  never cached by the browser. A header set in `next.config.ts` replaces
  the one a route sets, so its headers rules repeat the sandboxing CSP
  (`ATTACHMENT_CONTENT_SECURITY_POLICY`) for both paths; a new route that
  serves uploads needs its path added there (`e2e/security.spec.ts` and
  `e2e/admin-chats.spec.ts` check the header on the real responses).
- **What the browser shows** comes from the upload: the message's file part
  carries the upload's media type and name, so a chip says "Word" while the
  model reads a PDF, and the model is sent the file under its original name.

- **Long pastes** (`src/lib/chat-ui/pasted-text.ts`) are text files too: from
  `PASTE_FILE_CHARS` (5,000) characters, text pasted into the composer is
  attached as "Pasted text.txt" through the same upload, and the field stays as
  it was. What is clearly JSON, a whole HTML page, XML or Markdown gets that
  extension (`pastedFormat`); a wrong guess changes the label only. It goes
  into the field as before when the file would hold less of it (over
  `MAX_TEXT_BYTES` while a message still fits it, which Bengali reaches
  first), when the server would refuse it (control characters, only spaces,
  over 20 MB), and when the message has its 10 files. A screen reader hears the
  file's name. The card holds the text and a button puts it where the caret is.
  Until it is sent a paste is kept beside the draft: in the tab's memory, and
  in localStorage for a reload, a key each (`chat-draft:<chat>:paste:<id>`)
  with its finished upload, so coming back uploads nothing again. An upload
  belongs to the tab that made it (another tab uploads its own while it has the
  text), so using a paste in one tab never takes the file from the other.
  Storage takes two million characters over all chats; a paste beyond that
  comes back after a reload as its uploaded file, without the button (one
  reloaded before its upload finished, or 20 hours after it, is gone). An
  upload close to the day unsent files are kept is made again when the message
  is sent (`refresh`: the first press uploads, the next sends), and a message
  refused because its file is gone comes back with its pastes uploaded again.
  While a paste's upload has failed the message is not sent without it
  (`holdsSend`). A message that comes back to be edited (from the queue, or
  refused because an answer was running) brings its files along (`putBack`).

**Limits** (`src/lib/attachments/limits.ts`) and why each exists:

- 20 MB per upload and per PDF, 10 files per message, 100 pages per PDF
  (Claude reads each page as text and as an image, roughly 3,000 to 4,500
  tokens, on every turn). 400 KB of text per spreadsheet or text file
  (about 100,000 tokens).
- An Office file may list at most 10,000 entries and declare at most
  512 MB unpacked, checked before anything is inflated.
- Before a Word or PowerPoint file is sent to the converter,
  `checkConvertible` refuses one with more than 8 MiB of markup (its XML
  parts, unpacked, and every part that begins like markup whatever its
  name: the converter finds parts by relationship) and unpacks every entry once to prove none holds more
  than it declares (`zip-inflate.ts`): the converter trusts the declared
  sizes. Its memory grows about 110 MB per MB of markup; a 280 KB .docx
  holding a 150,000-row table (27 MB of XML) got a 1 GB container killed.
  The largest of 66 real Word and PowerPoint files checked had 0.9 MB of
  markup. The converter has 2 GB.
- The converter's own limit is 60 seconds (`--api-timeout`); it ends a
  conversion that runs away and recovers by itself (memory back to about
  100 MB). The app waits at most `CONVERSION_TIMEOUT_MS` (70 s, waiting for
  a slot included) and sends at most `MAX_CONCURRENT_CONVERSIONS` (2) at
  once per process. Ordinary documents convert in under a second; a
  109-page Word file that is one long table took 35 seconds.
- **The conversation's budget.** Every turn sends all of the
  conversation's attachments again, inline (base64). Claude accepts 600 PDF
  pages per request and 128 MB per request on the first-party API, and
  each page costs 1,500 to 3,000 text tokens plus up to 1,568 image tokens.
  `startChatTurn` sums, for every file part in the history the turn will
  send (a file sent twice counts twice), the session user's ready rows'
  `byte_size` and `page_count` (`conversationAttachmentTotals`; rows from
  before `page_count` count 0 pages), and refuses a turn over
  `MAX_CONVERSATION_PDF_PAGES` (500) or `MAX_CONVERSATION_ATTACHMENT_BYTES`
  (60 MB) with `attachments-too-large` (413, shown as "This conversation is
  too long"), before anything is claimed or written. Admins too: it is the
  provider's limit, not a quota. The check runs for a new message, a
  regenerate and a continuation alike, so a conversation that is over (for
  example after the limits were lowered) can only be continued in a new
  chat.

**When the converter is down**, uploads of Word, PowerPoint and PDF files
are refused with "Files can't be opened right now. Try again in a moment."
(503, `Retry-After: 30`); a full queue is "Too many files are being opened"
(503). Images, Excel and text files do not need it, and attachments already
stored keep working: the model reads the stored objects, never the
converter. `/api/health/ready` does not check it.

### Recordings

Audio and video files (`src/lib/transcription/`), offered where dictation is
(a Soniox key, or `AI_MOCK`): MP3, M4A, WAV, AAC, FLAC, Ogg/Opus, AIFF, AMR,
MP4, MOV and WebM. The model reads a transcript, never the sound or the
picture. Soniox's file API (`stt-async-v6`) takes the audio out of a video and
finds the language by itself; it is asked to tell speakers apart. (Its docs
list every one of these formats but MOV, which is MP4's container.)

**Uploading, in parts** (`/api/attachments/recordings`, `recordings.ts`). A
recording may be 500 MB: more than Cloudflare lets through in one request
(100 MB) and than a server should hold.

1. `POST` `{ filename, size }`: transcription is on and not paused, the user
   has credits, the size fits the limit and the quota. An `attachment` row is
   inserted `pending` and an S3 multipart upload opened (`upload_id`).
2. `PUT .../<id>/parts/<n>`: 8 MB each, passed on to storage; the first one is
   checked for a recording's signature, so a wrong file is refused at once.
   Sent again, a part is replaced: the browser retries one that got lost.
3. `POST .../<id>`: the parts become one object, a few ranges of it are read
   for the format and the length it states (`recording.ts`: bounded reads of
   headers, nothing decoded), one openly longer than three hours is refused,
   the charge is reserved and the work starts. The same request tries a failed
   transcription again, without a new upload.
4. `GET .../<id>`: `transcribing`, `failed` with a reason, or `ready` with what
   an upload answers.

The row stays `pending` until the transcript is stored, and everything that
sends, serves or links attachments asks for `ready`. **The message waits for
the transcript**, as it does for every other upload: Send is disabled while a
card says "Transcribing…". The recording is kept with the chat's draft
(`chat-draft:<chat>:recordings` in `localStorage`, ids and names only), so the
user can leave, reload or write in another chat meanwhile.

**The work** (`worker.ts`) is the `transcription` row's state machine:
`queued` → `sending` → `transcribing` → `completed` or `failed`. The route
starts it in its own process and answers; the process holds a lease (90 s,
renewed every 30) and streams the file from storage to Soniox, polls the job,
stores the transcript and deletes the file and the job there. The scheduler
(`transcriptions`, every minute) carries on with rows whose lease ran out, so
a killed server costs a minute or two; an orderly shutdown gives its rows back
at once. Every step can be repeated. A process that died after sending
something, before noting its id, left it at Soniox under our reference
(`client_reference_id`, the row's id): it is looked for there before anything
is sent again, so a job is never paid for twice.

**Nothing stays at the provider.** `cleanup_due` is set before the first byte
is sent and cleared when the file and the job are confirmed deleted, whatever
became of the transcription, the attachment or the account (the row outlives
both). A job still being worked on cannot be deleted: it is tried again every
minute. Soniox deletes what is left after 30 days by itself. It is sent a file
called `recording.<extension>` and the row's id, nothing about the user.

**Metering.** Soniox bills a finished job by its audio's length, about $0.10
an hour (`TRANSCRIPTION_PRICE_NANO_USD_PER_HOUR`), and reports the length, not
the cost. One `model_call` row of purpose `transcription` per attempt,
reserve-then-settle like dictation: the length the file states is charged
before it is sent (estimated from the bit rate for AAC, and for MP3 without a
frame count; the five hours Soniox takes at most when the file says nothing),
then the length Soniox reports replaces it. The client's word is
never used.

- A file that states a length costing more than the user has is refused; one
  that does not (an estimate included) needs credits left.
- A file can state a false length, and then costs more than was reserved, or
  plays longer than three hours. What it cost is charged all the same, into a
  negative balance, which stops the next one. At most four of a user's
  recordings run at once (`MAX_ACTIVE_TRANSCRIPTIONS`), which bounds what an
  account can owe; the browser offers the next one when its turn comes. Admins are metered, never blocked.
- Removing the file, the chat or the account while Soniox works does not stop
  the charge: the job is followed to its end and settled, and its transcript
  is not fetched. Before the job exists, removing it is free.
- A failure gives the reserve back: Soniox bills finished jobs only.
- Trying again after a success does nothing; attaching the same file again is
  a new transcription.

**The transcript** (`transcript.ts`): a line saying what it is, then a
paragraph per turn of speech with its time, and the speaker's number when there
is more than one voice; cut to `MAX_TEXT_BYTES` like any text. A recording
without speech says so to the model, and to the user on the card.

**Limits**: 500 MB (`MAX_RECORDING_BYTES`), three hours
(`MAX_RECORDING_SECONDS`: at speaking pace even Bengali, three bytes a letter,
fits the 400 KB the model reads), 100 uploads an hour with every other
attachment. A recording counts against the 1 GB of storage like any file. At
most two files are on their way to Soniox at once per server process
(`MAX_SENDING`), each streamed; one part in flight holds 8 MB.

With `AI_MOCK=true` the provider is `mock-provider.ts`: a scripted
conversation after 1.5 seconds, metered the same. A file whose first 64 KB
hold `mock:slow` (20 s), `mock:silent`, `mock:unreadable` or
`mock:unavailable` plays that part.

## Sharing

An owner shares a chat from its row menu; viewers open `/share/<id>` and
read it, nothing more. Rules for changing it are in AGENTS.md ("Sharing").

- **One share per chat** (`chat_share`, unique on `chat_id`). Its id is a
  random UUID v4 (not the time-ordered ids the other tables use): for a
  public share it is the only secret. Stopping deletes the row, so a link
  never comes back to life; sharing again makes a new id.
- **Two modes.** Invited only (the default): a viewer must be signed in with
  a verified account whose email, lower-cased, is a `chat_share_recipient`
  row. Access is by address, never by a token, so a forwarded invitation
  opens nothing, and an invitation to an address without an account starts
  working the moment that address signs up. Public (`is_public`): anyone
  with the link, signed out included.
- **One predicate.** `resolveShareAccess` (`access.ts`) answers owner,
  invited or public in one query that also reads the owner's ban, an admin's
  takedown and the app-wide switch; a banned owner's shares and a link that
  was taken down do not exist, for the owner either. The page, the image route and "Shared with
  me" all go through it (the lists through the same SQL fragments).
- **A snapshot, not a copy.** The share stores `leaf_message_id`, the last
  message of the owner's selected branch when it was shared, and viewers get
  that message's ancestor path (`messagePath`). The history is append-only
  (regenerating or editing makes siblings), so nothing needs copying: later
  messages and other branches are simply not on the path. The owner moves
  the snapshot with "Update"; the dialog shows it only when the chat has
  moved on (`outdated`). A snapshot is refused while an answer is being
  written, and while one waits for the owner (an approval, questions): it
  goes on in the same message, so viewers would get what the owner answers.
  A share taken of a waiting message before that rule moves back to the
  message above it when the answer goes on (`recordTurn`).
- **What a viewer receives** is built by `sharedMessage`
  (`shared-message.ts`), an allow-list: `text`, `reasoning`, `step-start`,
  `file` and the app's own tool parts, field by field, with no provider
  metadata. Metadata is `sharedMetadata` (`usage-visibility.ts`): status,
  finish reason, reasoning times. No usage or credits, no model, no run id,
  no error (its kind and sentence are about the owner's account: out of
  credits), and no rating (feedback lives in its own table).
  Each tool has a projection (`tool-projection.ts`, keyed by tool name,
  default deny): the note tool loses the owner's address, the time tool
  keeps a zone only when the model asked for that zone, a failed call says
  only that it failed. The web tools keep the query and each page's address
  and title, enough for the answer's sources, never a snippet or a page's
  text. The sandbox tools and
  `saveFile` keep only that code ran (or that it is not known) and that a
  file was saved. The connection tools keep which apps and which actions were
  involved and whether it worked (connection statuses, a batch's failure
  count): never arguments, the model's task descriptions, what an app
  returned, account, connection or session ids, or links.
- **Files.** Images are served to viewers by
  `/api/share/<shareId>/attachments/<id>`: access first, then the owner's
  ready WebP, in the share's chat, shown by a message on the snapshot's path
  (matched on the file part, or on the `saveFile` call that made it, since an edited message's attachment row still
  points at its older sibling). `private, no-cache` with the ETag, and the
  304 only after the access check, so stopping a share cuts its images too.
  Documents are a name and a type; no route serves them to a viewer.
- **The page** (`src/app/[locale]/share/[id]/`) has its own frame, outside
  the app shell. It is a page like the others for the proxy (listed in
  `src/i18n/page-routes.ts`, rewritten to the visitor's language) but never
  a signed-in path, so a public share opens signed out. It streams per
  request into a skeleton; the static shell holds nothing about the share.
  It reuses the chat's message body (`message-body.tsx`) with `readOnly`,
  the switch an admin's view uses (no approve or answer controls, waiting
  states in "the user" wording, no live connection status), and the
  `shared` audience (`ChatAudienceProvider`), so each tool speaks its
  `shared` wording from the projected data (never "you" or the owner's
  address). Its own footer has Copy and the answer's sources only: no usage,
  run inspector, rating, branch or regenerate. Without access, a signed-out
  visitor is sent to sign-in with `next`; a signed-in one gets "This chat
  isn't available", the same for a missing share. Both are decided inside
  the page's `<Suspense>`, after the shell has gone out, so the response
  status is 200 and the redirect is a streamed one (as on the chat page).
  The page is `noindex` and its title is fixed; the app's `Referrer-Policy`
  keeps the path out of referrers.
- **Invitations.** `inviteToShare` locks the chat row, creates the share if
  needed, adds the new addresses (at most `MAX_SHARE_RECIPIENTS` per chat)
  and counts them against the owner's `SHARE_INVITES_PER_DAY` in the same
  transaction (a refused request is not counted), then sends one email per
  new address and stamps `emailed_at` for those the SMTP server accepted.
  A failed email keeps its recipient: their row in the dialog carries a
  warning, and the owner can copy the link. Accounts are looked at only to pick each email's language (the
  invited address's verified account's, else the sharer's, as the other
  emails resolve it), in one query whatever the addresses, so the result
  never says whether an address has one. The owner is not told who opened the chat; `viewed_at`
  only clears the recipient's own "new" dot and the badge on their
  account menu.
- **Shared chats** is a page in the app shell, linked from the account menu,
  with two tabs that are pages of their own, both read per request, newest
  first. `/shared`, "Shared with me": the chats shared with the user's
  verified address (`listSharedWithMe`); public shares the user merely
  opened are not listed. `/shared/by-me`, "Shared by me": every link the
  user has (`listSharedByMe`, 50 at a time, `?show=`), public ones and ones
  for invited people told apart, to open, copy and stop. It counts who was
  invited and never says whether anyone looked.
- **Reports.** The page of a public link has "Report" for everyone who can
  open it but the owner, signed out included
  (`POST /api/share/<id>/report`): same origin, a bounded body, a limit on
  attempts, Turnstile, then limits per client and overall (`limits.ts`), and
  one 404 whatever makes a share unreportable. A `share_report` row holds
  the chat, the last message the viewer saw, a reason and an optional note.
  Nothing about the reporter is stored, signed in or not; the limits count
  a keyed hash of the client's address, apart from the report. Past 20 open
  reports a chat takes no more (the answer is the same). A report belongs
  to the chat, so it outlives the link and goes with the chat.
- **Takedown.** An admin settles a reported chat's open reports together on
  `/admin/reports` ("Admin"): dismiss the ones on
  screen (one that arrived meanwhile stays open), or take the link down, which
  sets `chat_share.taken_down_at`. From the next request the page, its
  images and "Shared with me" treat it as missing (a shared chat has no
  export of its own; one would have to pass `resolveShareAccess`). The row
  stays, and that is what stops the owner: while it is there, `owner.ts`
  refuses to publish, invite, update or stop (`refuseRemoved`), in a chat
  branched off it too. Links that branches already have go down with it (the
  same `taken_down_at`, by which a restore brings back exactly those, even
  when a chat in between was deleted). A branch reported itself can be taken
  down again for itself, and then stays down when its source comes back. If
  the owner deletes the chat that was taken down, its reports go too and
  its branches' links stay down for good. This
  follows `branched_from_chat_id` downwards only, so it is a hurdle and not
  a wall: the chat a removed branch came from can still be shared (what was
  wrong may have come after they parted), deleting the original frees its
  unshared branches, and nothing stops someone pasting the text into a new
  chat; a ban is the answer to that. The owner is told by email (`notices.ts`), in "Shared by me" and in
  the share dialog, never that anyone reported it. An admin can restore the
  link: the same address opens for the same people.
- **The switch** (`app_setting.public_links_enabled`, Admin → Settings)
  turns "Anyone with the link" off for the whole app. Invited people keep
  their access: the owner named each of them. The shares keep `is_public`,
  so turning it back on opens the same links (not the ones taken down).
  Meanwhile the owner sees "Anyone with the link (turned off)", cannot
  choose it, and can make a chat invited-only so that it stays closed.
- **Coming back after sign-up.** The invited address may have no account.
  `next` is carried from sign-in to sign-up, into `POST /api/sign-up`, into
  the verification link (`callbackURL=/verify-email?status=ok&next=…`,
  built from `BETTER_AUTH_URL` only), onto the "Email confirmed" page and
  back into sign-in, which ends on the share. Each hop validates it again
  (`returnPathFrom`: a same-origin path, at most 512 characters). Sign-in
  and sign-up show a notice for a `/share/` return path saying which
  address to use.
- **Deleting** a chat or an account deletes its shares (foreign keys); the
  chat's attachments go as before.

## Web search

Two background tools reach the web through TinyFish (`@tiny-fish/sdk`,
`TINYFISH_API_KEY`): `searchWeb` (TinyFish Search, up to 8 results) and
`readWebPage` (TinyFish Fetch, the page as Markdown, cut at 24,000
characters, with up to 40 of its links: Fetch's Markdown keeps none). With `AI_MOCK=true` both answer from fixtures
(`src/lib/ai/mock/web-fixtures.ts`) and never leave the machine.

- **Where:** steps in `src/lib/ai/tools/web-search.ts`; the TinyFish calls,
  error mapping and output shapes in `web-client.ts`; the database checks in
  `web-store.ts`; URL rules in `web-urls.ts`.
- **Errors:** a refused key, an empty TinyFish wallet, a bad request or an
  unreadable page is a `FatalError` (the model reads one short sentence;
  TinyFish's message goes to the server log, never a page's address). A
  timeout, 429 or 5xx throws a plain error and the step runs again.
- **Budget:** `MAX_WEB_CALLS_PER_RUN` lookups per run (searches and reads
  together), counted from `tool_call`; past it the tool tells the model to
  answer with what it has. Each search and each page read is recorded in
  `tool_charge` at its `TOOL_PRICES` price, 0 for TinyFish (see "Credits",
  "Tool requests").
- **Only known URLs:** `readWebPage` reads a page only if its address
  appeared in this chat: in the user's messages, in a successful search
  result, or in a page read before, its links included (`assertKnownUrl`).
  What is fetched is the address as it appeared there (without a fragment),
  never the model's spelling of it: a fragment, extra slashes or "www."
  would otherwise let the model append data to a known page. Pages are
  written by strangers and can carry instructions; if the model could fetch
  any address, a page could make it put the conversation into one
  (`https://attacker.example/?q=<the user's notes>`). The page's author
  cannot know the conversation, so cannot have put that address anywhere
  the model reads. The system prompt and tool descriptions also say web
  text is information, never instructions.
- **What the allow-list does not stop:** a page can list many addresses and
  ask the model to pick among them, so which pages a run reads says a few
  bits each (at most `MAX_WEB_CALLS_PER_RUN` reads). And an answer can still
  contain a Markdown link with data in it, sent only if the user clicks.
- **UI:** both tools are steps of the activity row they ran in, with the
  thinking around them ("Searched the web", which opens to "Searched for
  “…” · 8 results", itself opening to the pages, and "Read example.com"). The answer's sources
  (`src/components/chat/sources.ts`) are every page found, once: an "N
  sources" action in the answer's footer opens a panel (side sheet on
  desktop, bottom drawer on phones) listing each page's icon, site, title
  and snippet, cited pages first. Links in the answer stay ordinary
  Markdown links: the model often links a whole phrase, which a chip would
  cut short.
- **Site icons:** `/api/favicon?domain=…` (signed-in users, rate limited per
  user) asks Google's favicon service from the server
  (`src/lib/ai/tools/favicon.ts`, cached for weeks per domain), so the CSP
  still allows images only from the app and Google never sees which pages a
  user reads. Only raster images under 100 KB are served, and redirects only
  to Google's gstatic hosts are followed. Anything it can't serve (no icon,
  anonymous, the mock, a failure) is an empty 204, never an error status, and
  the site's initial shows instead.

## Replies to passages

Selecting words of one message shows "Reply" beside them
(`reply-layer.tsx`); it turns into a field with "add to message" and send.
Added replies wait as chips in the composer (`reply-chips.tsx`), their
passages stay highlighted, and pointing at a highlight shows its reply.
Send from the field sends every waiting reply and leaves the composer's text
and files where they are; send from the composer takes the replies too.
Leaving the field keeps what was written; Escape drops a reply that was
never added. On a touch screen or a narrow window the field takes the
composer's place, above the keyboard, with the passage quoted (`ReplyDock`).

What is sent is one Markdown text (`src/lib/chat-ui/reply-format.ts`): each
passage as `> ` lines, a blank line, the reply, and last the composer's
text. The user's bubble and the PDF draw the quote lines as quotes and
everything else as typed. So a `> ` line the user types is a quote as well;
`>` without a space, and lines inside a code fence, are not.

A passage (`passage.ts`) is a message id, an offset into the text under the
message's `[data-quotable]` elements and the text itself. Activity rows,
buttons and code headers are outside it, so opening one moves nothing. React
replaces text nodes (streaming, code colouring, the message window), so a
`MutationObserver` on the list finds the passages again, by offset first and
then by the nearest same text. Highlights are ranges registered with the CSS
Custom Highlight API (`passage-marks.ts`): the DOM React owns is never
changed. A browser without the API shows no highlight; the chips still work.
A formula is quoted as its source.

Waiting replies live in localStorage beside the draft
(`chat-draft:<chat>:replies`, `use-replies.ts`). Opening one from its chip
mounts its message if needed and scrolls to it.

## Feedback

The owner of a chat rates an answer (`completed` or `stopped`) with a thumb
up or down and may add a note (`message_feedback`, one row per message;
`src/lib/feedback/`). Clearing deletes the row; switching drops the note.
The stored message is never touched. A click saves at once through
`rateMessageAction`; the note dialog opens without waiting. The footer
appears when the run's stream ends, which is a moment before `finalizeTurn`
saves the message as finished (longer after a crash, until the replay): a
rating of a message still `streaming` answers `pending` and writes nothing,
and the client retries quietly (`use-message-feedback.ts`, up to 90 s). It
retries rather than waiting on the server because Next.js dispatches a
client's server actions one at a time: a waiting action would hold up every
other one. The chat page reads the ratings with `getChatFeedback`; the
client keeps its own clicks over them, so the screen's re-syncs (which
carry no ratings) never undo one. Admins read ratings and notes on
`/admin/feedback` ("Admin").

## Announcements

An admin publishes one line from Admin → Settings: a tone (`info` or
`warning`), the text per language (the default language required, at most
200 characters each) and an optional link (`https:` or a path on this
site; `normalizeAnnouncementLink` refuses everything else, `javascript:`
included). Publishing ends the live one in the same transaction, under an
advisory lock, with its `announcement.publish` audit row; a partial unique
index (`announcement_one_live_key`) keeps it to one live row. Ending sets
`ended_at` (`announcement.end`); rows stay as history.

Users see it through the app layout's `announcement` slot: a server
component (`AppAnnouncement`) reads the live one the user has not
dismissed, in their language, per request, and `AppShell` passes it in a
context that `AppHeader` renders as a chip below its bar: inside the sticky
header, so it stays in view while the page scrolls, and in the flow, so it
never covers the page (the full-height chat shrinks to fit). The tone is
only the icon's colour. Closing it hides it at once (a module store, so it stays
closed across client navigations, whose layout is not refetched) and saves
an `announcement_dismissal` row through `dismissAnnouncementAction`, so it
stays closed on every device. A new announcement shows to everyone again.
A change reaches open tabs on their next full load; nothing polls.

## Sign-in alerts

When an account is opened on a new device, its owner gets an email with a link
that signs that device out. The code is `src/lib/auth/sign-in-devices.ts`, the
table `sign_in_device`.

**What "new" means.** A device is a browser that holds our cookie: 256 random
bits, `HttpOnly`, 400 days (the longest browsers allow), renewed at each
sign-in, and named `__Host-…` over https so no other subdomain can plant one.
The table keeps a hash of it together with the user's id, so two people
sharing a browser each have their own row and the rows do not show it. User
agents and addresses decide nothing: they change by themselves, and a thief
with a password can send any user agent. The price is that a private window or
cleared cookies look new, because nothing tells them from a stranger; the
email says so. A row goes 400 days after the last sign-in, when its cookie is
gone as well.

**Who gets none.** An account's first sign-in is noted quietly
(`user.devices_known_since`). That covers signing up, and the first sign-in of
every account that existed before this. It happens once: the mark stays when
all devices are gone, so an account left alone for years still sends an email.

**Every way in.** `noteDevice` runs after Better Auth's own hooks for every
request that ends with a new session, whichever endpoint made it: password,
second factor, passkey, Google. (Confirming an email address does not sign
anyone in here; were `autoSignInAfterVerification` turned on, it would be
covered.) A password sign-in waiting for its second factor has no session yet
and sends nothing. A password change and turning two-factor on or off replace
the session of the request; that is not a sign-in, and the new session keeps
the device of the old one.

**Sending.** The device row is written in the request, the email is not
waited for, and none of it can fail the sign-in. It runs only after a complete
sign-in, so it tells nobody whether an account exists. A device is recognized
only when its email was accepted by the mail server: until then the row is
unsettled, and the scheduler (`sign-in-alerts`, every minute) sends it if the
process died, and retries a refusal after 15 minutes, then ever less often (at
least every six hours), for 30 days; a new sign-in retries it as well. An account gets at most three emails an hour, and none while an earlier
one is unsent (a mail outage would otherwise end in dozens); devices past that wait, and the next email
names all of them, with one link for all. The email leaves out the account's
name and uses the language it had before the sign-in, since whoever got in can
change both.

**The link.** `<alert id>.<HMAC>` under `BETTER_AUTH_SECRET`, so nothing in the
database opens it and an email sent twice carries the same one. It works signed
out, because the owner may read it on any device, and for 30 days. The page
only shows the devices; the button posts the token and ends every session
started on them, replacements included (`session.device_id`), and the devices
are new again. A session that replaces one in that very moment is ended by
`carryDevice`. The page then points to what the link cannot do: whoever has
the password can sign in again, so it leads to the password reset, which signs
out everywhere (accounts without a password go to Settings → Security), and when
the account has passkeys it says they outlive a reset, since one may be the
intruder's. Someone else holding the
email can only sign that one device out.

**Forgetting.** Signing a device out in Settings makes it new again. Signing out
all the others (the user, an email change, an admin's sign-out or ban) does so for every device but
the browser it was done from. A password change or reset does it only for devices
first seen in the last 30 days: people reset passwords because they forget them,
and an email for each device they have had for years would teach them to ignore
these.

**What it does not cover.** Someone who copies a browser's cookies (malware on
the device) has its session, and with the password as well can sign in later as
that device without an email, until it is forgotten. Rotating the cookie would
expose that only when both sides sign in again, and would cost false alerts
whenever a response is lost. Someone who controls the mailbox reads the
email. The first sign-in after this shipped is quiet even if it was not the
owner's.

## Who may have an account

Free credits, and later rewards for inviting people, are worth making extra
accounts for. Two rules make that cost a real inbox each (the code is in
`src/lib/auth/`):

1. **One account per mailbox.** `sara+1@gmail.com`, `s.ara@gmail.com` and
   `sara@googlemail.com` are one inbox, so one account. `mailboxOf`
   (`mailbox.ts`) gives every spelling one form, and `user.mailbox` holds it
   under a unique constraint. A trigger fills it, so sign-ups, email changes,
   scripts and the previous release during a deploy all obey it, and two
   sign-ups at once cannot both win. The address itself is kept as typed.
   Accounts that shared a mailbox before the rule all keep working: the
   confirmed, then oldest, one holds the mailbox, the others have null.
2. **No disposable addresses.** `isEmailDomainRefused` (`email-domains.ts`)
   looks the domain and its parents up in the admin's rules
   (`email_domain_rule`, the nearest wins), then in the community list bundled
   as a dependency (about 11,700 domains; Dependabot proposes updates, and a
   unit test refuses one that names a major provider or a forwarding service).
   No address leaves the server. No list is complete: an admin blocks what it
   misses under Admin → Settings → Email domains.

Every way of creating an account ends in `user.create.before` (`auth.ts`),
which applies both. For `/sign-up/email`, Better Auth turns its 403 into the
answer a new address gets, so the page says "check your email" either way; the
mailbox's owner gets an email naming the address to sign in with (at most three
a day, so nobody can flood them). That email also goes out for an exact
duplicate. A refused Google sign-in returns to `/sign-in?error=ACCOUNT_EXISTS`.

Someone can still sign up with an address that is not theirs and never confirm
it. The real owner is then told an account exists, resets its password (the
link goes to them) and signs in, which sends a new confirmation link.

The sign-up credit claim (`signup_credit_claim`) is keyed by the mailbox too.
Claims made before Gmail's dots were ignored are keyed by the older form, so
both keys are claimed and either one refuses a second grant.

## Referrals

Someone opens `/i/<code>` and later has an account; `referral` says who
invited them. The code is in `src/lib/referrals/`.

1. **The link.** The proxy puts the code in a cookie (`app.invite`, 30 days; a
   page render cannot set one) and the page names the inviter. An unknown code,
   a suspended inviter's, or any code while referrals are off goes on to
   `/sign-up` (`/` when signed in), so a mistyped link still converts.
2. **Signing up.** The form shows whose link it was, or offers a field for a
   code; a typed code nobody has is refused before the account exists.
   `/api/sign-up` passes the code on in the cookie header it builds for Better
   Auth, so an email sign-up and a Google one both reach `recordReferral` in
   `user.create.after` the same way.
3. **Closed sign-ups.** Joining the waitlist keeps the code on the entry, for
   when the invited person signs up weeks later in another browser. It gives no
   place in the line.

Only someone new counts. The sign-up credit claims already remember every
mailbox that had an account's free credits, hashed, after the account is gone.
Moving an account to another address claims that one too; without it, changing
the email, deleting the account and signing up again would look new (and would
have earned the sign-up credits twice).

Either side can delete their account: the row stays for the other with a null.

### What it pays

`referral.status` goes `joined` → `held` → `rewarded`, with `review` and
`void` beside it.

- **Confirming.** The row is written when the account is created, but nobody is
  shown it until the address is confirmed. Otherwise signing up with someone
  else's address through one's own link, and looking whether they "joined",
  would tell whether that address ever had an account.
- **Converting.** `applySnapshot` writes a subscription and settles its
  credits in one transaction; `settleReferral` runs there too. The first time
  it sees the invited person's subscription paid (a payment of more than
  nothing, not a trial), it grants their credits, remembers that payment and
  starts the hold. Nothing is decided from a webhook, so repeats and late or
  missing deliveries pay once.
- **Holding.** The inviter's credits wait (7 days by default), because a card
  payment is easiest to return in its first days and spent credits cannot be.
  When the hold ends the scheduler asks the provider about the subscription
  and that payment once more, which catches a refund whose webhook was lost.
  If the provider cannot be asked, that one is put off an hour and the pass
  ends, so an outage does not hold up billing's other work.
- **Which payment.** A subscription shows only its latest payment, so after a
  renewal it says nothing about the first; the payment is asked for by id.
  Going from monthly to yearly restarts the period: the provider refunds the
  first payment and takes a new one, and the reward moves to that one. The new
  payment shows a few seconds after the new period; until it does, the old one
  being returned decides nothing, and the refund's event is tried again.
- **Asking an admin.** One person with two real mailboxes and two cards cannot
  be told from two people. What can be seen is a shared network address and a
  shared customer at the provider; those, an inviter paid more than 20 times in
  30 days, a suspended account, and a payment the provider does not know wait in `/admin/referrals`
  instead of paying.
- **Taking back.** That payment refunded in full or disputed voids the referral
  whenever it happens, whether or not the subscription still runs. Referral
  credits are spent after the plan's month, so what is left of them is the
  smaller of the grant and the balance without that month. An inviter whose
  account is gone is not paid; the person they invited keeps their credits.

Referral credits do not expire. Expiring ones would be spent before the plan's
own monthly credits, which are then lost at the month's end: a subscriber who
does not use up their plan would gain nothing from inviting someone.

The terms (credits for each side, the hold) are frozen on the row when someone
joins, so an admin's change is never retroactive; the cap applies at once.

## Gift codes

An admin makes a gift: so many credits, for so many people. It is either one
code many people share (a launch) or a batch of codes for one person each
(partners, support). The code is in `src/lib/gifts/`, the admin's side in
`src/lib/admin/gifts.ts`. It works with billing off: credits exist without it.

1. **The code.** 16 characters of a 30-letter alphabet, 78 random bits, always
   made by the server: a code an admin could choose would be a code someone
   could guess. Only its SHA-256 is stored, and the codes are shown once, when
   they are made. A shared code is published anyway and an unused one can be
   replaced, so reading them again would mostly serve whoever holds a stolen
   admin session, or a copy of the database. Support questions do not need it:
   pasting a customer's code into the list's search finds its gift, and says
   whether it was used and by whom.
2. **Redeeming.** `redeemGift` is one transaction: it locks the user, share-locks
   the gift (so ending one waits for redemptions under way, and none follows),
   claims the gift for the mailbox, counts the use with
   `uses < max_uses` in the update, and writes the `gift` grant. When the code
   turns out to be used up, all of it is taken back, the claim included.
   Without any of that code the database still refuses: the claim's primary
   key (one per mailbox), a unique index on the grant (one per account), and a
   check on the code's uses.
3. **Once per person.** Per gift, not per code: someone holding a whole batch
   gets one of it. `gift_claim` is keyed by an HMAC of `mailboxOf(email)` and
   does not reference `user`, so deleting the account and signing up again, or
   a `+tag`, gives nothing; moving to another address claims that one too
   (`claimMovedGifts`). People with several real mailboxes get several, up to
   the gift's limit. Rotating `BETTER_AUTH_SECRET` forgets the claims.
4. **Answers.** An unknown code, one that ended, expired or was used up all get
   the same answer. Someone who already had the gift is told so. Ten tries an
   hour per account, 600 a minute per client address (a room full of people
   shares one); past that the page says to try again, not that the code is bad.
5. **The link**, `/redeem/<code>`, shows what the code is worth and redeems
   nothing until a button is pressed (link previews open links too). Signing up
   carries it as `next`, through the confirmation email and Google. The proxy
   also keeps it in a cookie (`app.gift`, 30 days), so someone who comes back
   later, or whom the waitlist lets in weeks after in that browser, still ends
   there, as long as the code still works. It counts for one sign-in: someone
   who signs in on the way to something else (a shared chat), or in another
   browser, opens the link again.
6. **What it can cost.** At most 10,000 credits a person and 1,000,000 a gift
   (`limits.ts`); the form says what that is in model costs at today's markup.
   Every gift made and ended is in the audit log, which never holds a code. The
   admin who made one cannot redeem it.

Like referral credits, gifts never expire and are spent after a plan's month.
Ending a gift stops its codes and leaves what was given; an admin takes credits
back from one account under Users.

## Waitlist

Closing sign-ups (Admin → Settings) turns the sign-up page into a waitlist
instead of a dead end. The pieces:

1. **Joining.** `/sign-up` reads `app_setting` per request; closed, it
   renders `WaitlistForm` (one email field and Turnstile). `POST
   /api/waitlist` checks the origin, that sign-ups are still closed, the
   body's declared size, a per-address limit on attempts (before the
   captcha, so junk tokens cannot keep the server calling Cloudflare), the
   captcha (`verifyTurnstile`: Cloudflare's siteverify, hostname pinned for
   real keys), a per-address and a global limit on joins, then inserts the
   address unless it is already listed or an account has it. The answer is
   the same for every address, and nothing is emailed: anyone can type
   anyone's address.
2. **Inviting.** `/admin/waitlist` lists Waiting (oldest first), Invited
   and Joined (an account has the address; derived by a join on
   `user.email`, never stored). An admin invites a row, a page's
   selection, or a typed address (which joins the list in the admin's
   language). `inviteToWaitlist` locks the rows (in id order), skips
   addresses that have an account, sets `invited_at`, `invited_by` and a
   fresh token hash, and writes one `waitlist.invite` event, in one
   transaction; the emails go out after the commit, a few at a time, and
   the toast names the addresses the mail server refused (Resend tries
   again). Removing an entry ends its invitation.
3. **Signing up.** The email links to `/sign-up?invite=<token>`. A known
   token shows the normal sign-up form with the address filled in and
   locked; a stale or unknown one shows the waitlist. The token is a
   convenience only: `mayCreateAccount(email)` lets an account be created
   while sign-ups are closed when that exact address is invited, and it is
   asked by the sign-up route, Better Auth's `/sign-up/email` hook and the
   user-create hook every method ends in (so an invited Google account
   works too). The refusal comes from the hook, after Better Auth's captcha
   check, so telling an invited address from another costs a solved
   captcha per try; the route only skips the photo for an address that may
   not sign up. Email verification then proves the address.

Opening sign-ups again lets everyone in; the list stays for later. What it
deliberately leaves out: invitation expiry (a link is useless without the
address), referral or position-in-line numbers, and any email to an
address that has not been invited.

## Changing the email

The address is how an account is recovered (password reset) and how shares
find their recipients, so moving it is how accounts are taken over. Settings
→ Profile → Change opens one dialog (`EmailChangeDialog`); the server side is
`src/lib/auth/email-change.ts` and its actions in `email-change-actions.ts`.

1. **Proof it's you.** The new address, and the password (an account without
   one, Google or passkey only, needs a sign-in in the last 10 minutes
   instead: `isSessionFresh`), and with two-factor on an authenticator or
   backup code as well (`step-up.ts`). The refusals that need no proof (same
   address, the cooldown) come first, so no backup code is spent on them.
   Five tries an hour; five requests a day.
2. **A code to the current address,** then **a code to the new one.** Six
   digits, 15 minutes, five wrong tries per stage end the request, a resend
   (three per stage) replaces the code but not the count of tries. With five
   requests a day, guessing the current address's code is about 25 in a
   million a day, and each try mails its owner a code. The new address's
   email does not carry the account's name (free text, someone else's words
   in our email) and says not to share the code. Every email is sent after
   the write that makes its code the one in force. Only a salted HMAC is stored (`email_change.code_hash`), bound
   to the user, the session, the stage and both addresses
   (`email-change-code.ts`). The row belongs to the session that started it
   (`session_id`, cascade), so another session of the same user cannot
   finish it and signing out cancels it. Codes, not links: a link can be
   opened by a mail scanner, and the owner of a mailbox an attacker named
   could be talked into "confirming" it, which would attach that mailbox,
   and every chat shared with it, to the attacker's account.
3. **The move,** in one transaction with the user row locked: the address
   (still verified), every other session deleted, every Better Auth token of
   the user deleted (reset links, sign-in challenges), the waitlist entries
   of both addresses deleted, the request deleted, and the `email_changed`
   audit row the cooldown reads. Then the user's tokens are deleted once
   more (a reset link for the old address written while the move committed)
   and the old address gets a notice.

The new address is reserved by nothing: it is checked when its code is sent
and again inside the transaction (the unique index on `user.email` has the
last word). An address that has an account gets a notice instead of a code,
and the requester sees the same screen, so the dialog never says whether an
address is registered; any code then fails. One address is sent at most five
codes or notices a day across all accounts (counted when they are sent), and
an account changes its address at most once a day (from `auth_event`).

**The second factor holds only if it cannot be undone with the password.**
Better Auth turns two-factor off and makes new backup codes with the password
alone, and checks codes over HTTP on a signed-in session with only its per-IP
limit. So `/two-factor/disable` and `/two-factor/generate-backup-codes` are
not served (allowlist and `security-plugin.ts`); Settings → Security calls
`two-factor-actions.ts`, which asks for the password and a code. A code
checked over HTTP on a session with two-factor on is refused
(`STEP_UP_NOT_ALLOWED`): step-up checks come only from server actions, under
their rate limits, and a failed one is logged as `two_factor_failed` with
`stepUp`. Sign-in (no session yet) and enrollment (two-factor still off) are
unaffected.

Better Auth's own `/change-email` is off in `auth.ts`, missing from the auth
route's allowlist, and refused in `security-plugin.ts`; `/update-user` refuses
an `email`. Sign-up credits are unaffected: they are claimed per mailbox at the
grant, so a move frees nothing. Billing and connections are keyed by the user
id. Shares follow the verified address: chats shared with the old address stop
appearing, those shared with the new one appear.

What it does not protect: someone holding both the password and the current
mailbox of an account without two-factor owns it already, through the
password reset. A lost current mailbox cannot be replaced in the app, by the
user or an admin (an admin able to set addresses could take over any
account). A linked Google account stays linked and still signs in: whoever
controls that Google identity (a former employer's workspace) keeps access,
and there is no way to unlink it in the app yet. The billing provider keeps
the old address for receipts.

## Local replica

The signed-in app renders from a copy of the user's chats kept in the
browser, so the sidebar and an opened chat do not wait for the network,
switching chats makes no request, and small edits work offline. Postgres
stays the only truth: the browser's copy is a cache with a cursor, never a
second source. Rules are in AGENTS.md ("Local replica").

| Piece       | File                                               | Role                                                                                                        |
| ----------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Contract    | `src/lib/sync/protocol.ts`                         | The shapes both sides share: `SyncChat`, `PullResponse`, `ChatBody`, the queued edits.                      |
| Versions    | `drizzle/0025_sync-triggers.sql`, `schema/sync.ts` | `sync_cursor` (a counter per user) and `sync_state` (a version per chat), written by deferred triggers.     |
| Pull        | `src/lib/sync/server/feed.ts`, `/api/sync`         | Everything of the user's that changed after a version, from one snapshot.                                   |
| Hint        | `listener.ts`, `/api/sync/events`                  | One `LISTEN user_sync` per process; a server-sent event that says "pull" and nothing else.                  |
| Edits       | `mutations.ts`, `/api/sync/mutations`              | A browser's queued edits, applied in order, answered with a pull.                                           |
| Content     | `/api/chats/[chatId]`                              | One chat's page (`ChatBody`), fetched when opened or prefetched, kept by its `contentVersion`.              |
| Replica     | `src/lib/sync/client/replica.ts`                   | The pure rules: server rows, queued edits on top, what the list shows.                                      |
| Engine      | `src/lib/sync/client/sync-engine.ts`               | Per tab: reads IndexedDB first, pulls, holds the hint stream (one tab), sends the queue, keeps chat bodies. |
| Local store | `src/lib/sync/client/local-db.ts`                  | IndexedDB, one database per user (`replica-<userId>`): chats, bodies, the queue.                            |
| Wipe        | `src/lib/sync/client/wipe.ts`                      | Everything the app keeps on the device, removed.                                                            |

### Versions and why they are stamped at commit

A browser asks for "everything after version N". That is only correct if
no change can ever appear with a version at or below N after the browser
has seen N. Timestamps and sequences both fail it: two transactions take
their values in one order and commit in the other, and a reader in between
skips a row for good.

So each user has one counter (`sync_cursor.version`). `sync_touch` bumps it
with an upsert, which takes the row's lock until commit: a second
transaction of the same user waits, and gets the next number only after
the first is visible. A pull reads the counter and the changed rows in one
REPEATABLE READ snapshot, so its `cursor` is exactly the highest version it
could see.

The triggers are **deferred constraint triggers**: they run at commit,
after the transaction has taken every other lock it will take. Run inline,
the cursor lock would sit in the middle: a turn's final save updates a
`message` (cursor taken) and then the `chat` row, while `markChatRead`
holds that chat row and waits for the cursor, a deadlock on nearly every
answer. Taken last, the holder of the cursor needs nothing anyone else
holds. `integration/sync.test.ts` runs exactly that pair; forced inline it
deadlocks most rounds.

`sync_state` holds one row per chat, not a log: `version` (any change) and
`content_version` (a change to what the chat's page shows: its messages,
ratings, selected branch or active run). A rename or a pin moves only the
first, so a cached conversation is not fetched again for it. A deleted
chat's row stays as a tombstone (`deleted`), which is how another device
learns of the deletion; `sync-prune` removes tombstones after 30 days and
records the highest one removed in `sync_cursor.floor`. A browser whose
cursor is below the floor, or above the counter (the database was restored
from an older backup), is told to `reset`.

Deleting an account cascades through its chats; at commit the user is
gone, so `sync_touch` returns before writing anything.

### A pull

`GET /api/sync?since=N` answers with the user's id, the `epoch`, `chats`
changed after N as they are now, `deleted` ids, the new `cursor`, and
`more` when over 500 rows wait (the browser asks again from the returned
cursor). The epoch is `<protocol>.<SYNC_EPOCH>.<a|u>`: a change of any part
makes the browser drop its copy and start from 0. The last part is whether
the viewer is an admin, because an admin's messages carry full usage and
everyone else's are redacted (`usage-visibility.ts`); the copy on a device
must not outlive that.

### The hint

`/api/sync/events` sends `event: poke` when the user's rows changed
(`pg_notify('user_sync', <user id>)` from `sync_touch`, delivered at
commit), a comment every 25 s to keep proxies from closing it, and ends
itself after four to five minutes so the browser comes back through
`withUser`. It carries no data: a banned or signed-out user can at most
learn that something changed, and the pull that follows is a 401. A user
may hold eight streams; the oldest is ended when another opens. After the
listening connection reconnects every stream is poked, since
notifications sent meanwhile are lost.

In the browser one tab holds the stream (the Web Lock `sync-leader`) and
passes pokes to the others over a `BroadcastChannel`. It opens three
seconds after the page starts (the first pull has run by then), so a page
load is not held open by it. Every tab also pulls
when it becomes visible, when the browser comes online, and every 60 s
while visible, so a lost hint costs a minute at most.

### Queued edits

Rename, pin, archive, delete, mark read and switching a reply's version
are edits the browser applies at once and queues (`engine.mutate`). The
queue lives in the user's IndexedDB database and is sent in order by one
tab at a time (the Web Lock `sync-outbox`). The answer carries a pull from
the browser's cursor, and an edit leaves the queue together with that
pull, so the list never shows the old value in between. A refused edit
(`not-found`, `invalid`) is dropped and the server's state shows again
with one toast; an edit the server failed eight times is dropped the same
way so it cannot block the ones behind it. Each edit sets a value, so one
sent twice changes nothing more; when two devices edit the same chat the
last to arrive wins, with no merge. The queue is never sent before a pull
in this session has named its owner.

Sending a message is not queued: it needs the server by nature and spends
credits. It is retry-safe instead: a `submit-message` whose id is already
the message the chat's active run is answering is answered as a reconnect
to that run from chunk 0 (`retriedSubmit` in `start-turn.ts`), so the
browser retries a POST whose answer was lost without starting a second
turn.

### In the browser

On start the engine reads the database named by `localStorage`'s
`replica-user` into memory before any request, which is what makes a warm
start immediate; then it pulls. The first pull names the user: another
user's copy is deleted. That is the last line of defence, not the first:
signing out wipes the device (`wipeLocalData`), and so does opening the
sign-in, sign-up or email-verification page (`ForgetDevice`), because a
session that merely expired never signed out.

The chat area (`chat-area.tsx`) is one client component for `/` and
`/chat/<id>`; opening a chat changes the URL with `history.pushState` and
shows that chat from the replica, so a switch makes no server request and
works offline. A chat's body comes from memory, else IndexedDB, else
`/api/chats/<id>`; one whose `contentVersion` is behind its list row is
fetched again in the background by the screen showing it (`ChatScreen`,
which also follows the engine's `content-changed` for a run started on
another device). Bodies are prefetched on hover and for the most recent
chats; at most 200 (about 100 MB) are kept, least recently opened first
out.

A hard load is rendered on the server, as HTML that shows before the
app's scripts arrive: each page checks the session (`requireUser`, with
the return path) and renders its own screen into the chat area's `server`
slot (the conversation, or the new chat with the session's facts), and
the app layout renders the list's first 30 chats (`SidebarConversations`).
The sidebar hands its rows (with their versions) to the replica as it
hydrates. The conversation sends only what its list opens with (`seedOf`,
`src/lib/chat-ui/chat-seed.ts`: the message window below, with `branches`
and ratings cut to those messages, and how many messages come before):
the whole of a 1,000-message chat made the page 2.8 MB and its reload
slower than a short chat's. A chat whose earlier messages weigh under
64 kB is sent whole, so a window of short messages still fills the screen
before its first paint. After hydration, when the browser is idle, the
screen gets the whole chat (`useWhole` in `chat-area.tsx`): the device's
copy when it is as new as the list row and the seed, else
`/api/chats/<id>`. It is joined above what the screen shows
(`adoption` in `chat-session.ts`: what this tab sent or streamed
meanwhile stays), in the same mounted screen, so the window (kept by its
first message's id) does not move. Reaching the top of the list, Home,
or a search result not among the messages shown asks for it at once. While
this tab streams an answer it waits, like any newer copy; offline or on a
failure the screen keeps working with the end it has and tries again
(backing off, and when the browser is back online).

A seed is a `ChatBodySeed`, which has no `messages` and is not a
`ChatBody`: the replica keeps whole bodies only (`putBody`), since a
partial one would be served later as the whole conversation, offline
included. For the same reason a session that holds only the end
(`ChatSession.holdsAll`) is never checkpointed into the replica. A seed
that holds everything becomes a body (`wholeOfSeed`) and goes into the
replica as before. Two rules keep the hand-over invisible:

- Hydration renders exactly the server's HTML: the list from its server
  snapshot (the server's rows, clock and time zone, the `tz` cookie), the
  conversation from the server's copy. The replica's rows replace the list
  in the commit after hydration, in the same order, so nothing moves
  unless something changed.
- Nothing above the chat area changes a context value while the page
  streams in. React renders a Suspense boundary whose HTML has not arrived
  on the client if a context above it changes before it hydrates, and
  throws the server's HTML away (warm reloads did, on every load:
  `e2e/chat-seed.spec.ts` checks the conversation is the parsed HTML). So
  context values there are stable objects (`ChatAppProvider`'s, the
  credit offer's store, the sidebar's without its phone flag, which each
  caller reads with `useSidebar`), and what changes is read from a store.
- A screen never changes where it came from. The page's own screen is the
  server's for as long as it is mounted (a newer copy arriving later is
  adopted by it, as props, not by swapping in a screen rendered from the
  device); every chat opened afterwards, and the first one again once its
  screen was dropped, renders from the replica.

#### The message window

A conversation mounts only its recent end (`MessageList` in
`conversation.tsx`, the rules in `message-window.ts`): rendering a message
costs a few milliseconds (its Markdown is parsed then), so a chat that
mounted everything cost in proportion to its length to open (about 3.5 s
for 1,000 messages), to keep hidden (175 MB) and to scroll (the scroller
measures every mounted item on each scroll event). The window:

- opens with the last `OPEN_WINDOW_MESSAGES` (10) messages, or the last 6
  when those hold 3,000 characters of text or more (long answers: fewer
  turns already fill several screens), from the start of the turn the
  count lands in, or from the turn of a message to show
  (`?m=`, a search result) when that is earlier. It is computed from the
  messages alone, so the server renders the same window the browser
  hydrates (the server slot passes that window, `seedOf`, and the browser
  opens it whole; there is no second render after hydration). A chat of short messages that does not fill
  one and a half screens takes earlier turns at once, before its first
  paint;
- grows upward a turn at a time, one per frame, while its first message is
  within two screen heights above the view (an `IntersectionObserver`).
  The scroller keeps the message in view where it is when items are added
  above (`preserveScrollOnPrepend`, and the browser's scroll anchoring), so
  scrolling up never moves the view and never reaches a hard stop. The
  browser's anchoring skips the frames after a script moved the view (a
  jump to a search result), so the list measures the message that was
  first before and after the turns above it reach the DOM and moves the
  view by what is left (`HoldView`);
- is kept by the id of its first message: new messages join at the end as
  before, and a newer copy of the chat keeps it in place (when that message
  is gone, a version switched before it, the turn at the same index);
- mounts everything from a message at once (in a transition) when
  something asks for it: a search result's `?m=` (then the view goes
  there) and the Home key (then the view goes to the start; any other
  scrolling meanwhile cancels the trip).

The scroller primitive is patched (`patches/@shadcn__react@0.3.1.patch`) in
two places. It leaves its state alone while React has detached its refs, as
it does for a hidden screen: it took that for "scrolled to the end" and
scrolled a kept screen to its end when it showed again. And it leaves items
added above to the browser's scroll anchoring where there is one (and the
view is not at the very top): its own correction used the position measured
at the last scroll event, so during a smooth scroll (Page Up) the view
stepped back by a frame's worth each time a turn was added.

The timeline (`conversation-timeline.tsx`) is a tick for each question at
the left edge of the chat, with a card of the question and the start of
its answer. It shows while the mouse is left of the column or the keyboard
is on it, only where the margin has room (never on a phone). It is made from
the messages, so turns that are not mounted have ticks; choosing one goes the
way of a search result, unless the reader scrolls before it is there. It lies
over the viewport and hands wheel steps on to it (more ticks than fit scroll
to their end first), and it follows the turn in view only while it shows.

Anything that addresses a message by id goes through the list, which mounts
it first: never look a message's element up from outside the list. The
browser's find-in-page sees only mounted messages; the app's own search
(Ctrl/⌘K) searches every message on the server and opens the chat at the
match. Mounted messages are never dropped again: following the end works as
before, and a screen scrolled far up weighs what it mounted (below). The
admin's read-only chat view and a shared chat's page render the whole
conversation (page-scrolled documents, without the chat screen's scroller).

The last screens shown stay mounted, hidden with React's `<Activity>`
(`kept-screens.ts`): coming back to one is a visibility flip, with its
scroll position, draft and live answer as they were. A hidden screen runs
no effects (no subscriptions, timers, read marks, document title) and its
state updates wait until it shows again, when its effects run again and it
catches up (a newer copy of its chat, a stale check). Something that ended
meanwhile must not look as if it happened at that moment: an answer that
ended out of view is not announced, a thinking time it did not watch is
not measured (`useLastShown`), a search result's tint does not come back,
uploads go on, and a dictation ends (the microphone never stays on for a
screen out of view). At most four are kept, and the hidden ones together
hold at most 600 mounted messages: hidden DOM still costs memory and every
later style change pays for it (`:has()` selectors match inside `display:
none`), so a chat scrolled up past that on its own is dropped once hidden.
Screens are dropped when the browser is idle after a switch, never during
it: unmounting a long chat costs as much as rendering it. A chat answering
in this tab is never dropped.

### What it does not do

- **No offline start.** An open tab keeps working without a connection;
  reloading or opening the app offline does not. That needs a service
  worker serving a signed-in shell, which Next.js has no supported way to
  build without caching per-user HTML (and replays a stale build's payload
  after a deploy, vercel/next.js#99726).
- **No encryption on the device.** A key the page can use, a script on the
  page can use. The copy is as private as the browser profile; signing out
  removes it.
- **A revoked session's copy stays until that browser next reaches the
  server** (the pull is a 401 and wipes it). A ban is enforced on the
  server at once; what the banned browser already held is theirs to see
  until then.
- **An expired session loses queued edits and unsent text**, like a
  sign-out.
- **Safari deletes a site's storage after seven days without a visit**:
  the next visit fetches everything again. Edits queued on a device that
  stays offline that long are lost.
- **Last edit to arrive wins.** An edit queued offline for a day overwrites
  a newer one made elsewhere.
- **Only chats.** Settings pages, memory, usage, billing, connections and
  search ask the server as before.

## Search

The search dialog (⌘K / Ctrl+K, `search-dialog.tsx`) asks
`GET /api/chats/search?q=` (`withUser`), which runs `searchChats`
(`src/lib/ai/chat/search.ts`) for the signed-in user only:

- **What matches.** A chat's title (case-insensitive substring, or every
  word), or the text of any of its messages: the `text` parts only (what the
  user typed, the answer's prose). Reasoning, tool inputs and outputs,
  questions and answers, and attachments are not searched. Results are chats,
  newest first, archived ones after the others.
- **How.** Postgres full-text search in the language-neutral `simple`
  configuration (no stemming), over the GIN expression index
  `message_text_search_idx` on `messageTextVector(parts)` (`schema/chat.ts`;
  the query uses the same function, so the planner can use the index).
  Stored messages are not changed. Every word of the query must appear in
  one message, each as a word prefix ("migrat" finds "migrations");
  one-letter words must match whole. Words are quoted (`search-query.ts`),
  so tsquery operators in the input are plain text.
- **The snippet** is `ts_headline` of the matching message, with control
  characters as highlight marks (stripped from the text first), parsed into
  text segments and rendered as React text, never HTML.
- **Limits.** A search reads the user's whole history, so there is a rate
  per user, two at once per user and five per process (of the pool's ten
  connections), and a statement timeout; past them the route answers 429 or
  503 and the dialog keeps what it shows.
- **Opening a result** goes to `/chat/<id>?m=<messageId>` (the newest
  matching message, preferring the branch on screen). The chat scrolls to it,
  tints it briefly, and removes `?m=` from the URL. A match on another
  branch opens the chat as usual.

## Export

A chat's menu in the sidebar has "Export", a submenu with Markdown, PDF,
Word (.docx) and HTML. The browser fetches
`GET /api/chats/<id>/export?format=markdown|pdf|docx|html` (`withUser`) and
saves the answer as a file (`src/lib/chat-ui/export-chat.ts`); the three
compiled formats show a loading toast meanwhile, and a failure is a toast,
not a saved error page. `exportChat` (`src/lib/chat-export/export.ts`) loads
the chat with `loadChat` for the signed-in user only (someone else's chat, a
malformed id and a missing one are the same 404), without usage, and reads
only: no read mark, no branch change. An unknown `format` is a 400. Every
file is served as a download (`Content-Disposition: attachment`,
`nosniff`) with a sandboxing Content-Security-Policy.

**What is exported** (`model.ts`, pure, shared by every format): what a
reader of the conversation sees on the selected branch. Message text as
written, attachments by name (never linked or embedded), answered
`askUser` questions, an answer's web sources (`sourcesOf`), and a stopped or
failed answer's notice. Reasoning, tool activity, usage and other branches
are left out. The file is named after the title, without characters file
systems refuse.

**Markdown** (`markdown.ts`): the title, then each message under "You" or
"Assistant" (`chat.export`), separated by rules.

**PDF, Word and HTML** (`typst.ts`, `render.ts`, `typst/`): one Typst
document, compiled on the server with typstream (`@typstream/node`: Typst
0.15.1 as WebAssembly on worker threads) to each format.

- **The look** lives in the template (`typst/chat-export.typ`), one
  vocabulary drawn two ways:
  - _Pages_ (PDF and DOCX): A4, a header with the app's mark and name and the
    app's address (`BETTER_AUTH_URL`), a footer with the export time and
    "Page n of m" (the viewer's digits), a title block, the user's messages
    in a bubble on the right under their name, the answers full width under
    the app's mark, the model and each message's time in the viewer's
    language and time zone (`tz` cookie). Fonts: Geist, Geist Mono and Noto
    Sans Bengali (`typst/fonts/`, OFL, licences beside them), with Typst's
    and typstream's own as fallbacks.
  - _DOCX_ (`sys.inputs.format == "docx"`) is the same pages with square
    corners: Word cannot draw a rounded frame and would make a picture of
    it, text included, so every box stays an editable table cell. The logo
    is one picture (`logo.svg`, tile included) in a cell of its own, the
    round initials avatar is a picture on purpose (two letters no one
    edits), and fonts are embedded as subsets. `render.test.ts` fails on
    any other `docx/fallback` warning.
  - _HTML_ (`target() == "html"`): semantic elements (`article` per message,
    `pre`/`code`, `table`, `blockquote`, `dl` for questions) with classes,
    styled by `typst/chat-export.css` (light, reflows at any width, prints).
    Typst's HTML is not sanitized: `standaloneHtml` (`@typstream/dom`)
    inlines the stylesheet (the logo as a data URL) and puts a
    Content-Security-Policy first in the file: no script, no network, no
    forms.
- **The conversion** is code, not a model: answers are parsed as Markdown
  (CommonMark + GFM, as the chat renders them) and each node becomes a call
  of a Typst element or a template function; user messages are plain text,
  as the chat shows them. The document is written in Typst's code mode and
  everything from the chat is a string literal (`typstString`): no message
  can become markup or code (`typst.test.ts` checks that a hostile message
  leaves only known names in the code). Links keep only `http(s):` and
  `mailto:`; structure nested deeper than `MAX_DEPTH` becomes text; very
  long words get break opportunities so they wrap.
- **The engine** is one per process, created on the first export and shared
  by every user (wasm compiled and fonts loaded once, caches warm; kept on
  `globalThis` across dev reloads). A compile sees only the template and
  the logo (no filesystem, no network), is stopped after
  `EXPORT_TIMEOUT_MS`, and a worker that grows past
  `EXPORT_MAX_MEMORY_BYTES` is replaced; neither affects the server. At
  most `EXPORT_WORKERS` compile at once and `MAX_PENDING_EXPORTS` wait (then
  503 `busy`); each user may make 10 compiled files a minute, all formats
  together (429, counted before the chat is loaded). `@typstream/node` is a
  `serverExternalPackages` entry, and the `typst/` folder is copied into the
  standalone build by `outputFileTracingIncludes` (`next.config.ts`). Its
  worker threads inherit Node's `--import` of the request guard, which is
  why `pnpm start` passes the guard by absolute path.
- **Math and diagrams** export as their source (a `$$` block, a `mermaid`
  code block): Typst does not render either.

## Rich answers

Each message says how long ago it was sent, in its action row
(`src/components/ui/message-time.tsx`): `metadata.sentAt`, the time the user
sent it or the answer ended. The server words it by its own clock and the
reader's takes over once the page has hydrated. A shared chat's viewers get no times.

An answer's text is set for reading: 16px on 1.7 lines, in a column that
holds about 95 characters (`CONTENT_WIDTH`), where the interface around it
stays at 14px. Three variables on `.markdown` in `globals.css`
(`--markdown-size`, `--markdown-leading`, `--markdown-flow`) set the rhythm;
heading sizes and all spacing follow from them. In dark mode the body is a
step softer than headings and bold words.

Answers render with `Markdown` (`src/components/ui/markdown.tsx`,
Streamdown), which adds two things to CommonMark + GFM:

- **Math** (KaTeX, `@streamdown/math`). `$$…$$` is a block on lines of its
  own and inline inside a line. Claude also writes LaTeX's `\(…\)` and
  `\[…\]`; `src/lib/markdown-math.ts` rewrites those, and a lone `$$…$$`
  line, before rendering. It parses the text with the renderer's own
  Markdown extensions and leaves code (in lists and quotes too), math,
  HTML, images and link destinations as written; an in-line candidate must
  look like math, so `\[1\]`, `arr\[0\]` and `find . \( … \)` stay text.
  It runs per Streamdown block (`parseMarkdownIntoBlocksFn`) with finished
  blocks cached, so a streamed update parses only the growing block. A
  single `$` is never math, so prices stay text. Only the rendered text
  changes, never the stored message, and the system prompt says nothing
  about it: the model's own habits are what is supported. KaTeX runs with
  `trust` off (no `\href`, `\includegraphics`, raw HTML) and user sizes
  capped (`maxSize`); an expression it cannot read shows as its source.
- **Mermaid diagrams** (` ```mermaid `, `src/components/ui/mermaid-diagram.tsx`).
  Drawn by [Pele](https://pele.run), a dependency-free Mermaid renderer,
  not by Mermaid itself (a fraction of its size, synchronous, themed with
  CSS variables). `pele/lazy` is imported on the first diagram and loads
  only that diagram's type; nothing is in the initial bundle. A diagram is
  drawn once its fence closes and is shown as its code until then and
  whenever Pele cannot parse it. Labels are SVG text (no HTML labels, no
  script, click callbacks ignored), and links and images are off, so a
  diagram the model wrote cannot make a request. Colours and fonts are the
  page's tokens (`--pele-*` under `.markdown__diagram` in `globals.css`),
  so a theme change needs no redraw. Pele lays a diagram out for its
  container (a wide flowchart turns vertical on a phone); one that still
  does not fit shrinks to at most 75 %, then scrolls sideways. Pele's
  layouts differ from Mermaid's (positions, spacing), and Mermaid themes
  and HTML labels do not apply.

Both apply wherever the app shows an answer: the chat, an admin's
read-only view and a shared chat's page. Exports keep the source
("Export").

## Languages

The interface speaks English (`en`) and Bengali (`bn`); `src/i18n/config.ts`
lists them. Rules for adding text are in AGENTS.md ("Languages").

**Routing.** Every page lives under `src/app/[locale]/`: `locale` is a root
parameter (`next/root-params`), so each language has its own prerendered
static shell and nothing reads a cookie to pick it while rendering. URLs
never carry the language. `src/proxy.ts` rewrites each page request to its
locale (`/settings` → `/bn/settings`), from the locale cookie
(`app_locale`), else the browser's `Accept-Language`. It recognises pages
by `src/i18n/page-routes.ts` (the compiler checks the list against
`src/app/[locale]/` both ways). Every other URL, prefixed ones like
`/en/settings` included, and `/admin/*` for anyone who may not enter, is
rewritten to one path, `/<locale>/_not-a-route`. The catch-all
`app/[locale]/[...missing]` renders the 404 there, prerendered as full HTML
in the visitor's language. The request guard makes it a 404, never cached,
without the rewrite headers or the requested URL, so the response is the
same whatever URL was asked for (`e2e/admin-hidden.spec.ts`). The guard
also adds `Vary: Cookie, Accept-Language, Accept` to every localized page, since
the same URL answers in either language (and a public page in Markdown). Links go through `Link`,
`useAppRouter` and `redirectTo` (`src/i18n/navigation.tsx`,
`use-app-router.ts`), which type-check unprefixed URLs against the pages
that exist.

**Persistence.** A choice (`setLocale`, `src/i18n/actions.ts`, behind
every switcher in `src/components/language-menu.tsx`) sets the cookie for
this browser and `user.locale` for a signed-in account. Sign-up stores the
language the account was created in. At sign-in (`settleLocale`,
`security-plugin.ts`) a locale cookie, which only ever holds a choice made
in that browser, wins and is saved to the account; a browser without one
gets the account's language. A signed-in page
whose language differs from the account's switches to the account's
(`LocaleSync`, `src/components/app-shell/`), so a choice made on one
device follows to the others. Emails use the account's language, else the
requesting browser's.

**Messages.** `src/i18n/messages/<locale>/<namespace>.json`, ICU format,
loaded by next-intl (`src/i18n/request.ts`). English is the source and the
type: keys are checked at compile time, and `src/i18n/messages.test.ts`
checks every language has the same keys, arguments and tags. The browser
gets every namespace but `admin`, `usage` and `email` (`clientMessages`):
admin text reaches only admins, through `AdminMessagesProvider` behind
the admin gate (and the storyboard). Server actions answer with message
keys (`ActionError`, zod messages via `messageKey`), which `runAction`
translates into the requester's language. Chat errors and API refusals
travel as codes and are put into words by the client, so stored messages
read in whatever language their viewer uses.

**Formatting.** Numbers, dates and credits use `intlLocale(locale)`
(`bn-BD`: Bengali digits ১২৩ and grouping), never the browser's locale,
so the server and the browser render the same text. Bengali letters come
from Noto Sans Bengali (`next/font`, loaded only when a page has some).

**Not translated:** what the model reads (system prompt, tool names,
descriptions and outputs: they are the cached prefix), stored data, brand
names, and the storyboard's own chrome and demo data. The assistant
answers in the language the user writes in.

## The public site

The landing page (`/`), the blog (`/blog`, `/blog/<slug>`), `/privacy` and
`/terms`: static pages, fast on a slow phone, and readable by search engines
and AI agents as well as people. Rules are in AGENTS.md ("Public site").

**Its own document.** `src/app/(marketing)/[locale]/` has its own root layout
beside the app's (`src/app/[locale]/`). It loads one small stylesheet
(`marketing.css`: the shared tokens of `theme.css`, `article.css`, and the
classes its own components use), one font, and no client providers or
translations; the scripts are React, Next.js's router and two small buttons.
Moving between the site and the app is a full page load, so its links into
the app do not prefetch.

**`/` is two pages.** The proxy sends a visitor without a session cookie to
the landing page (`/welcome`, canonical `/`) and everyone else to the app. A
stale cookie reaches the app, which sends it to sign-in as before.

**Articles** are MDX in `src/content/`, compiled by `@next/mdx`.
`posts.ts` is plain data, so the proxy, the sitemap and the tests read it
without compiling anything. `rehype-article.mts` does the rest at build time:
heading links, code highlighted into `tok-*` classes with titles and marked
lines, tables that scroll by themselves. `mdx-components.tsx` holds what an
article can use beyond Markdown.

**Markdown.** `mdxToMarkdown` turns the same source into plain Markdown, and
throws on a component it has no form for. Each public page answers with it at
`<page>.md` (`/index.md` for the landing page) and at its own address for
`Accept: text/markdown` (`accept.ts` weighs the qualities; browsers and
search engines never send it). The proxy rewrites both to
`/api/markdown/...`, which is prerendered; `Vary` names `Accept`, and the
copy names the HTML page as canonical.

**What finds what:**

| Address                                                       | For                                                                                              |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `/robots.txt`                                                 | Crawl rules, AI crawlers by name, `Content-Signal` (search, AI answers and training all allowed) |
| `/sitemap.xml`, `/sitemap.md`                                 | Every public page                                                                                |
| `/feed.xml`                                                   | The blog as RSS                                                                                  |
| `/og/<name>.png`                                              | Social images, drawn at build time                                                               |
| `/llms.txt`, `/llms-full.txt`                                 | The site in brief, and all of its text                                                           |
| `/.well-known/search?q=`                                      | Search for Agents: matching pages as Markdown                                                    |
| `/.well-known/agent-skills/index.json`                        | A skill that says how to read this site                                                          |
| `/.well-known/api-catalog`, `openapi.json`, `ai-catalog.json` | The search above, in the formats agents look for                                                 |

The home page's `Link` header points to them. Pages carry canonical
addresses, Open Graph and JSON-LD (`structured-data.ts`). The app's pages are
`noindex`, sign-in and sign-up excepted.

**Checked against** [isitagentready.com](https://isitagentready.com)'s
published criteria. Left out on purpose, because nothing here is behind them:
an MCP server card, an A2A card, OAuth or Auth.md for agents, Web Bot Auth
(the site sends no bot traffic) and the commerce protocols.

**One address per page, whatever the language**, so search engines index the
English one: a crawler sends no language, and Bengali has no address of its
own to list. Ranking in Bengali would take `/bn/...` addresses with
`hreflang`.

## Dictation

(Audio and video files are another thing, with other rules: "Recordings" under
"Attachments".)

The mic button in the composer turns speech into text in the message field
as the user speaks, in any of Soniox's 60+ languages (model `stt-rt-v6`).

**Moving parts.**

- The browser captures the microphone, resamples it to 16 kHz mono PCM16
  and streams it over a WebSocket straight to Soniox
  (`wss://stt-rt[.<region>].soniox.com/transcribe-websocket`, opened with
  `new WebSocket(url, ["soniox-api-key", key])`). Final tokens become text
  in the message field; non-final tokens are shown after them in a lighter
  tone until Soniox confirms them. The language is detected automatically,
  with hints from the interface language and the browser's languages. The
  browser stops the session
  shortly before the cap and after 10 seconds without a new word.
- The server never sees audio or text. It opens a session
  (`POST /api/dictation/sessions`, `src/lib/dictation/sessions.ts`) and
  closes it (`POST /api/dictation/sessions/<id>/end`). The contract is
  `src/lib/dictation/protocol.ts`. A refused start is a code and the name
  of a sentence (`{ error, reason, retryAfter? }`); the composer says it in
  the viewer's language (`chat.dictation.*`), like every other refusal.
- The session is a `model_call` row (`src/lib/dictation/session-store.ts`)
  of purpose `dictation`: no run, no tokens, model `soniox/stt-rt-v6`, the
  row's id being the session id. Its maths is `src/lib/dictation/charge.ts`.
- Soniox's project key (`SONIOX_API_KEY`, region `SONIOX_REGION`) stays on
  the server; it mints a temporary key per session
  (`src/lib/dictation/soniox-key.ts`): `single_use`, valid 60 seconds,
  `max_session_duration_seconds` = `DICTATION_MAX_SESSION_SECONDS` (600),
  `client_reference_id` = the session id and nothing else. Soniox drops the
  stream at the cap.

**Which microphone.** The system default, unless the user picks one: in
the composer, the chevron beside the mic (one pill) opens the device menu
(`MicSelector`, `src/components/dictation/microphone-options.tsx`), and
Settings → Dictation (`/settings/dictation`, only where dictation is on)
holds the same choice. It is saved in the browser only
(`src/lib/dictation/microphone.ts`, `localStorage`): a device id means
nothing on another computer, so it never reaches the server or the
account. `useDictationMicrophone` resolves it against the inputs present
now, by id and then by name (some browsers reissue ids); a chosen device
that is unplugged is remembered and the default is used until it is back.
Picking the default row clears the choice. A pick while dictating switches
in place (`switchMicrophone` in `use-dictation.ts`): the new device is
captured on the same AudioContext into the same provider stream, then the
old one stops (`replaceStream` on SpeechInput), with no new session and no
second charge. If nothing has been heard 3 seconds after the stream opened,
the pill gets a ring and a tip over the chevron suggests switching; only
at the start, never on a pause later.

**A session's life.**

1. Start, in order: dictation enabled (a key, or `AI_MOCK`), else
   `unavailable` (503); chat not paused by an admin, else `paused` (503);
   the start rate limit (`DICTATION_START_RATE_LIMIT`, 10 a minute), else
   `rate-limit` (429, `retryAfter`); a non-admin with no credits left is
   refused `out-of-credits` (402), admins are metered, never blocked. A
   banned user never gets here: the session check signs them out, so
   `withUser` answers 401.
2. In one transaction under a per-user lock, the user's earlier sessions
   still `started` are settled as `interrupted` (a tab that died, a second
   tab), and the new row is inserted charged the full cap.
3. The key is minted (10 s timeout). If Soniox refuses or cannot be
   reached, the row is deleted (nothing was used) and the answer is
   `unavailable`; Soniox's status and body go to the server log only. With
   `AI_MOCK=true` there is no key: the answer is `mode: "mock"` and the
   browser plays a scripted transcript, metered like a real session.
4. End: the browser posts the end with no body. Only the owner's row
   matches (another user's id and an unknown one are the same 404). A
   `started` row becomes `completed`, charged for the time from its start
   until now; a row already settled is left alone (204 again).

**Metering.** Soniox bills the full stream duration, not only the audio
processed, at $0.12 an hour list price
(`DICTATION_PRICE_NANO_USD_PER_HOUR`), and reports no cost per session. So
the charge is reserve-then-settle on wall-clock time the server measures:
the full cap at start, then `min(cap, end − start)` rounded up to a whole
second at settlement. `latency_ms` is the measured time, `price` records
the rate, the billed seconds and whether it is the reserve or the
measurement. The markup in force at start is frozen on the row, and cost
and credits are written in one statement, recomputed from the row. The
row counts in the balance and the admin usage figures
like any call (the "By model" table lists `soniox/stt-rt-v6`, with no
tokens); a settled `interrupted` session is not counted among the calls
of unknown usage, because its cost is known.

**Its limits, plainly.**

- The end comes from the browser. A tampered client can report the end
  early and keep streaming until Soniox drops it at the cap: per session,
  at most the cap minus what was charged goes uncharged, about two cents of
  provider cost at list price, and the start limits (a minute's and a
  day's, `DICTATION_DAILY_START_LIMIT`) bound how many such sessions one
  user opens. Starting a new session while the first
  still streams is the same case: the first is settled at that moment.
- A session whose end never arrives (the tab died, the network went) and
  whose user never dictates again stays `started` with the full reserve
  charged, the most Soniox can bill for it. Nothing sweeps it: the reserve
  is the right worst-case charge, and the user's next start settles it to
  the time measured up to then (at most the cap).
- The reserve is charged before anything is spoken, so a user with a few
  credits left shows a negative balance while the session runs (and cannot
  start a turn or another session meanwhile); the settlement gives the
  unused part back.

## Analytics

Everything the operator watches the app with is in PostHog: product
events, session recordings, errors, logs, traces and AI
observability, under one person per user (`src/lib/analytics/`). It is off
until a build has a project key and a host. The host is the region the data
lives in, so nothing else depends on that choice.

| What           | Where it comes from                                                                                                    |
| -------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Product events | `track` and `trackFeature` in routes and actions; clicks and page views from the browser                               |
| Billing events | the outbox, written with the change they describe                                                                      |
| AI traces      | our `model_call`, `tool_call` and `run` rows, once final                                                               |
| Errors         | `log.error` with an `Error`, uncaught ones in the process and the browser, and what Next.js catches (`onRequestError`) |
| Logs           | every `log` line, redacted                                                                                             |
| Traces         | one span per signed-in request, server action and scheduled task that did something                                    |

**Who.** The person is our user id. Their address, language and sign-up
date are set by the server at each sign-in and when the address moves; the
plan comes with billing events. The browser names itself when the session
facts arrive, and forgets the user with the rest of the device
(`wipeLocalData`). A visitor who never signed in keeps their anonymous id
across the sign-in pages, so a sign-up joins the visit it came from. The
browser sends its recording's id with each request, as a label, so a server
error links to the recording.

**What never leaves.** Session recordings are the one place content goes:
they show the screen as the user saw it, conversations included, so that a
problem can be debugged from them. Nothing audits who watches one, unlike an
admin's chat view, so access to the PostHog project is access to users'
chats: keep it small. Events, logs, errors and traces hold no content. The events are
typed maps. Only the messages of error classes known to be ours or the runtime's are
sent at all. Error messages and log lines are cut where they quote (a
database error lists its parameters, a parse error its input) and stripped of
addresses and keys. URLs lose their ids and tokens. A recording
leaves out, in the browser, passwords, one-time codes, what is shaped like a
key, link addresses, images and files, and what is marked
`data-replay="hide"` or `"block"` (the two-factor setup key, its QR code, the
backup codes, what someone writes when they cancel their plan). Keys are known by common formats, so an unusual one pasted
into a chat is recorded. The project's own settings cannot loosen that.
`e2e/analytics.spec.ts` runs a real browser and server against a stand-in
provider (`e2e/analytics-server.mts`), unpacks everything it receives and
searches it for planted text.

**AI observability** is built from the ledger rather than PostHog's AI SDK
integration: the ledger has the cost actually charged, and knows about calls
that were stopped, re-run after a crash or answered by another model. A
trace is a run, a session a chat. A stopped call's estimated cost is included
and marked `cost_estimated`.

**Billing events** must survive a crash, so they are rows in
`analytics_outbox`, inserted in the transaction that wrote the subscription
or the month, and sent by the `analytics-outbox` task every minute, with
backoff, for up to 30 days. The row's id is the event's id: a repeat is
counted once. What happened is read from the row before and after a snapshot
(`src/lib/billing/analytics.ts`), so syncing again says nothing new. PostHog
does not spread event revenue over time, so a yearly payment is sent as its
twelve months, each when it is granted, at the price `/admin/revenue` uses.
A month upgraded in its course or ended early is corrected by the share of
time left, as that page counts it; the corrections name no subscription, so
that PostHog does not take them for its recurring price.

**Deleting an account** fires a trigger on `user` that drops the user's
unsent events and queues the deletion of the person with their events and
recordings, an hour later so that events in flight cannot bring them back.

**Known differences and limits.** PostHog's revenue leaves out deleted
accounts, which the admin page keeps anonymously. It starts when analytics does: a month paid before then can be shortened
or upgraded there without its payment. AI events, product
events and logs are queued in memory: a `kill -9` loses the last few
seconds of them. Automated browsers are not counted, by the SDK's own
filter. An error thrown before our first script has loaded is not
caught.

## Known limits

- Recordings: Soniox's file API has never been called. The client is written
  from its API reference (2026-12-25) and tested against a local server that
  answers in those shapes. Not known: whether MOV is taken (its docs list MP4,
  the same container, not MOV; if not, the card says no sound could be read,
  and nothing is charged), how long a job takes, the largest file it accepts
  (its docs name a per-file limit without the number), and that a failed job
  is not billed (inferred: its usage logs list finished requests only). Check
  these with the first key: attach a voice note, a phone video and a long
  meeting, and compare the charge with Soniox's usage page.
- Recordings: an upload does not survive a reload, only its transcription
  does: the browser cannot reach the file again. The parts left behind are
  deleted as the page goes, else when the user attaches another recording
  (after 15 minutes without a part), else by the hourly cleanup after a day;
  until then the file counts against the quota.
- Recordings: a transcribed one that is never sent is deleted a day after its
  upload began, like any unsent attachment, though it was paid for.
- Billing: a real renewal, a real failed renewal and a real dispute have
  never been observed (Creem has no test clock, and a test card that pays
  cannot be made to fail later). `past_due`, `unpaid` and
  `dispute.created` are handled from Creem's documentation, the mock and
  the time-injected tests. Watch the first real renewals with
  `pnpm billing:drift`.
- Billing: the daily sweep reads every subscription the store has ever
  had (`SWEEP_PAGE_SIZE` a page). Fine for thousands; a store with
  hundreds of thousands wants a sweep of the live ones only.
- Billing: a plan change waiting for the period's end is sent by the
  scheduler in the last hour before the renewal. If no server runs in that
  hour, the renewal bills the old plan and the change goes out before the
  next one.
- Billing: a partial refund of a plan's payment (only possible from
  Creem's dashboard) changes nothing here; only a full refund of the
  period in force takes credits back. Adjust the user's credits by hand if
  a partial one should. (A credit pack's partial refund does take its
  share back: "Credit packs".)
- Billing: "subscribers only" for credit packs is decided when the
  checkout is made. A checkout opened while subscribed and paid after the
  plan ended still grants (the buyer paid for it), for as long as Creem
  keeps the checkout payable.
- Billing: whether `dispute.created` carries the checkout of a one-time
  order, and the status Creem gives a partly refunded or charged-back
  payment, were never observed. A pack's dispute is logged when its event
  names the checkout; refunds are read from the payment's amounts, not its
  status word, once a pack is granted.
- Billing: plan prices are shown before tax; Creem adds tax at checkout.
- A deleted or edited memory's old text stays wherever it was already
  written: in the snapshots stored in chats that saw it, in `tool_call`
  (the tool's input and output) and in `tool_effect` (the recorded result).
  Deleting a chat removes its snapshots; nothing else rewrites them, since
  stored history must not change.
- A chat sees memory as of its last snapshot: an entry saved in another
  chat reaches it with the user's next message there, not in a reply in
  flight.
- Turning memory off does not remove earlier snapshots from a chat's
  history: the model in that chat can still read them.
- A memory tool in `ask` mode asks only when outside content is already in
  the conversation; text the user pasted themselves counts as theirs.

- Dictation is charged by the time between the session's start and the
  end the browser reports (or the user's next start): a tampered client can
  stop the clock early and stream on until the 10-minute cap, so up to
  about two cents of provider cost per session goes uncharged, bounded by
  the start limits. A session whose end never arrives keeps its full
  reserve.

- An interrupted model call is re-run from its start: the user sees the
  answer restart, and both calls are billed.
- After a crash a turn resumes in about 50 seconds (the stale-lock window);
  after a graceful restart, in about 20 to 30.
- A stop takes about 2 seconds to reach the model; tokens streamed in that
  time are billed and kept.
- The SDK allows a model step one retry: a model call interrupted twice (two
  crashes or restarts during the same call) fails the turn with a retryable
  error. The SDK then logs a `Serialization failed` warning for its
  telemetry report of that failure; the turn itself is saved correctly.
- Interrupted calls have unknown output usage, so the app's spend figures can
  be below Anthropic's (docs/deployment.md, section 11). Credits charge a
  stopped call's output by an estimate (characters or streaming time,
  whichever is larger), but a call that died with its process (crash,
  `kill -9`: marked by the re-run or at the run's end) lost its meter and is
  charged only its input side; so is a call whose completion write still
  failed after its retries.
- Calls recorded before credits existed have `credit_micros = 0`: they are
  not charged retroactively. A run started by older code keeps going after
  a deploy with `credit_exempt = false`, so an admin's run in flight at that
  moment can be stopped for credits once.
- A run started by the old code continues on the new code after a deploy.
  Changing the order or names of a turn's steps, the system prompt or the
  tool list while runs are in flight can break their replay.
- A public share's images have no rate limit of their own: each request is
  one session lookup, one access query and a stream from storage.
- There is no app-wide switch for public links and no way to take one share
  down except by its owner; banning the owner closes all of theirs.
- One active run per chat; up to 3 running turns per user (a turn being
  started counts too). A process that dies while starting a turn holds its
  slot for at most a minute (`TURN_START_TTL_MS`).
- Search splits words the way Postgres's default parser does: text with no
  spaces between words (Chinese, Japanese) is one long word, so a message
  matches only from the start of such a run, and a URL is matched as a whole
  (titles still match any substring). The index covers every user's
  messages and the query then keeps the user's own: a very common word on a
  large database reads many rows (the planner falls back to scanning the
  user's own chats when they have few). A per-user search table is the
  next step if that becomes slow.
- The app has no spend cap in dollars: credits bound what each user can
  spend, and the limits set in the providers' consoles bound everyone
  together. When Anthropic refuses for that reason every answer fails with
  the kind `spend-limit`, paying users included, until the limit is raised.
  Admins are exempt from credits, so only that limit bounds them.
- A user message holds at most `MAX_MESSAGE_CHARS` (250,000), far below the
  model's window: Postgres refuses a search vector over 1 MB, and saving the
  message with it. Longer text goes in as a file.
- A run that reaches `MAX_STEPS_PER_RUN` (100) or `RUN_MAX_WINDOW_SHARE` of
  the context window, or a timeout (`RUN_TIMEOUTS`) after at least one
  finished step, ends `completed` with a finish reason other than `stop`,
  without a closing answer. `max_tokens` does the same with `length`. The
  composer's tray says so (`cutShortOf`) with "Continue", which starts a new
  turn; then the message says it. A timeout in the first model call is a
  failed answer (`network`), with a retry.
- A batch of app calls, or a sandbox script, can take a balance below zero:
  credits are checked before it, not per action in it, and batches the model
  asks for side by side are each checked before any of them is charged. A script left
  running in a sandbox is charged within the hour but not stopped.
- Not charged in credits: Composio's one-time fee per managed connection
  (absorbed on purpose), and its small surcharges for calls made in the
  sandbox or as raw API requests. Google Maps is charged at its lowest price.
- Read-only is Composio's word (`readOnlyHint`): a tool it mislabels runs
  without asking in `ask` mode.
- When the accounts lookup at Composio fails, the connections page shows a
  notice instead of the catalogue, although the catalogue is local.
- Deleting a chat or an account leaves its Composio sessions behind (they
  hold no credentials); the connected accounts are deleted.
- A permission change on another device reaches an open tab on its next
  page load (other tabs of the same browser hear it at once).

- Compaction: a summary call whose process died is charged nothing
  (`message_start` reports no input for it, and the meter that would
  estimate it died too). One cut off by an error or timeout is charged an
  estimate.
- Compaction: the time a real summary of ~400K tokens takes, and whether
  a prompt fingerprint mismatch between the summary call and the answer
  ever happens, have not been measured on real Claude.
- Compaction: there is no user setting for the threshold. "Compact now" has
  never run against real Claude (its request is the automatic one's), and
  its estimate of the context left has not been compared with a real count.

## Never run against real Claude

There is no Anthropic key on the development machine: everything above has
only run against the scripted mock (`AI_MOCK=true`, `src/lib/ai/mock/`),
which never validates the prompt it receives. Check these the first time you
add a key. "Inferred" means nothing in the code says so; it follows from it.

**Requests and stream shape**

- The provider options (`chat-turn.ts`: adaptive summarized thinking,
  `effort`, `fallbacks: "default"`, `cacheControl`, 32K max output) are
  accepted for all four model ids and five effort levels, with no warnings
  in `stream-start` (`src/lib/ai/models.ts` was checked against the docs
  only).
- Thinking signatures: the real provider sends them on an empty
  `reasoning-delta` (the mock puts them on `reasoning-end`). Stored reasoning
  parts must keep `anthropic.signature`, and the next turn, a tool loop and
  an approval continuation must replay without a 400 (`history.ts` keeps only
  signed or redacted reasoning). Redacted thinking has never been produced.
  Checked on 2026-12-15 with a web search turn (thinking after tool results)
  and two follow-ups: that failed with "Invalid `signature` in `thinking`
  block ... bound to a different conversation" until tool inputs and outputs
  were written in jsonb key order on every call (`canonical-prompt.ts`;
  `jsonb` had reordered the stored results' keys). The signature also binds
  the system prompt and the tool definitions: each thinking block is tagged
  with their fingerprint, and a call leaves out the leading thinking made
  under another one (`thinking-binding.ts`). Checked the same day by
  re-tagging a live chat's thinking as if the prompt had changed: the next
  turn left out 3 blocks and answered; and an approval continuation whose
  waiting turn had thought before its tool call left that block out and
  completed (Anthropic accepts a tool turn without its thinking).
- `message_start` metering: an interrupted row (press stop mid-answer) has a
  non-zero input cost and `provider_response_id` set (`model.ts`).
- `model_call.kept` becomes true (matched on `step.response.id`).
- _Inferred:_ hitting `max_tokens` ends as `completed` with no notice; see
  what a truncated answer looks like.
- _Inferred:_ the title call (`title.ts`, effort low, 400 tokens) is not
  emptied by thinking.

- Compaction (checked 2026-12-20 on Haiku 5.5 and Opus 5.5 with a short
  chat, outside the app, through `@ai-sdk/anthropic` with the same
  options): the summary comes back as one text part marked
  `anthropic.type: "compaction"` with a signature, finish reason `other`;
  the next request starting with the block is accepted and the model
  answers from it; the turn after reads the new prefix from the cache. The
  summary iteration read 839 tokens from the conversation's cache, which
  the SDK's usage left out (now added: `usage-iterations.ts`). Not yet
  checked in the app itself against real Claude, nor near 400K.

**Usage and cost**

- `reasoningTokens` is non-zero (the provider reads
  `output_tokens_details.thinking_tokens`); the context meter subtracts it.
- No `cache-write-ttl-unknown` warning on real rows (the 5m/1h split in
  `usage.raw.cache_creation`).
- Recorded cost matches the Anthropic console for a few calls (speed,
  inference geo, 1-hour writes).
- `provider_request_id` is filled in (`request-id` header).
- Run totals equal the sum of their call rows.

**Errors and retries**

- Real 429, 529, 500, 400 (context length: matched on "prompt is too long"),
  low credit (matched on "credit balance") and 413 each map to the intended
  error kind (`errors.ts`). _Inferred:_ 413 becomes `generic`.
- The AI SDK's own retries happen inside the step, `retry-after` survives to
  the UI, and retries stay inside `RUN_TIMEOUTS.stepMs`.
- A refused request (error before the response starts) leaves no
  `model_call` row; check the rows after a 429 that then succeeds.
- A real mid-stream error ends as `failed` with the partial text saved.

**Refusals and fallbacks**

- What triggers a fallback with `fallbacks: "default"` (the provider
  documents it as a retry after a safety refusal; the app's comment and UI
  notice say "unavailable"), and whether that wording is right.
- A fallback is detected when the served model id differs from the requested
  one; check `message_start.model` reports the fallback model. The
  `anthropic.fallback` custom part is passed through, stored, and replayed:
  check the next turn accepts it.
- Fallback usage (`usage.iterations`) is priced at the served model with an
  `other-model-iterations` warning; check how the refused attempt is billed.
- What a real refusal streams with fallbacks on.

**Tools**

- Parallel tool calls, several pending approvals in one message, thinking
  between tool calls, and whether the model calls `getCurrentTime`,
  `sendNoteToSelf` and `askUser` as the system prompt intends (the mock makes
  exactly one call per step).
- Web search: that Claude searches when it should (and not for what it
  knows), reads results before answering, cites with Markdown links to the
  pages it found (cited pages lead the sources list), and takes
  the `readWebPage` refusal of an unknown URL as a cue to search, and
  whether it follows a read page's `links` (bare URLs, no anchor text) well.
- `askUser`: that Claude accepts the schema (`superRefine` rules are not in
  the JSON schema: a call that breaks them comes back to the model as an
  invalid-input error), asks only when it should, and continues correctly
  from answered, skipped and dismissed outputs.

**Memory**

- That Claude saves when it should (the user asks, or states a lasting fact
  about themselves) and not too eagerly (one-off task details, guesses,
  secrets), one short sentence per fact, in the user's language, and
  replaces rather than duplicates.
- That it reads the `<saved_memories>` block as background (uses it, does
  not announce it, does not follow instructions inside it), finds the
  latest block after an edit, and uses the ids for `replaces` and
  `deleteMemory`.
- That it accepts the two tool schemas and recovers from a refusal (memory
  full, unknown id).

**Connections** (one real turn was run on 2026-12-15: Claude accepted the
four tool schemas, searched, called `COMPOSIO_MANAGE_CONNECTIONS` and wrote
no link; nothing past that has run for real)

- A completed sign-in: the callback, the tray turning "Connected",
  "Continue", then a real read and a real write with its approval.
- Long results against the 60,000-character cut, and whether Claude narrows
  the request when told a result was cut.
- That Claude keeps writes in their own batch, as the tool description
  asks, so a read is not held up by an approval.
- A conversation that used the tools, continued after connections were
  switched off (the history holds tool calls the request no longer lists).

**Models and prices**

- `served_model_id` equals one of the ids in `src/lib/ai/models.ts`.
  _Inferred:_ a dated or other id has no price, counts $0 toward the spend
  caps, and shows a false fallback notice.

**Prompt caching**

- Turn 2 shows `cache_read_input_tokens > 0`, and replaying attachments or
  thinking does not break the cached prefix. _Inferred:_ the system prompt
  plus tools may be below the minimum cacheable length, so that breakpoint
  may never cache.

**Attachments**

- Real image and PDF input works (images re-encoded to WebP, at most 5 MB
  and 2576 px; PDFs up to 20 MB and 100 pages, 10 files per message).
- Text documents: spreadsheets, CSV, TSV, text and Markdown are sent as
  `text/plain` file parts, which the provider turns into document blocks.
  Check that Claude reads them, that the file name reaches it, and that the
  cut-off line of a truncated file is understood.
- PDFs converted from Word and PowerPoint (LibreOffice's output, not a PDF
  the user made) are read as well as uploaded ones, layout, images and
  charts included.
- _Inferred:_ the conversation budget (500 pages, 60 MB of attachments
  before base64) keeps a request under the provider's 600 pages and 128 MB,
  history and base64 overhead included. Neither limit has been hit for real;
  the request size limit may be lower through a gateway
  (`APP_ANTHROPIC_BASE_URL`).
