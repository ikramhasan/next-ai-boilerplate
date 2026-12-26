# Next AI Boilerplate

[![CI](https://github.com/ikramhasan/next-ai-boilerplate/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ikramhasan/next-ai-boilerplate/actions/workflows/ci.yml)
[![CodeQL](https://github.com/ikramhasan/next-ai-boilerplate/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/ikramhasan/next-ai-boilerplate/actions/workflows/codeql.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/ikramhasan/next-ai-boilerplate/badge)](https://scorecard.dev/viewer/?uri=github.com/ikramhasan/next-ai-boilerplate)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

**A production-ready starting point for AI SaaS products.** Accounts, a
durable Claude chat that survives reloads and server crashes, credits and
metering, an admin area, file attachments, web search, voice dictation,
connected apps, two languages, and a path to production. It is built
strictly: typed end to end, zero lint or type warnings, and tested at every
layer.

```
Next.js 16 · React 19 · TypeScript (strict) · Tailwind CSS v4 · shadcn/ui on Base UI
Drizzle + Postgres 18 · Better Auth · AI SDK 7 · Workflow SDK · Biome · Vitest · Playwright
```

---

## Contents

- [Features](#features)
- [How the chat works](#how-the-chat-works)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Scripts](#scripts)
- [Project layout](#project-layout)
- [Quality gates](#quality-gates)
- [Deploying](#deploying)
- [Starting a new project from this template](#starting-a-new-project-from-this-template)
- [Documentation](#documentation)
- [Contributing, security and license](#contributing-security-and-license)

## Features

### Chat

- **Durable answers.** Each answer runs as a Workflow SDK run stored in
  Postgres. It keeps going after a reload, a closed tab or a server crash,
  and the client reconnects to the stream where it left off. The stop button
  stops the run on the server.
- **Instant, and readable offline.** Each browser keeps a copy of the user's
  chats and renders from it: the list and an opened chat never wait for the
  network, other tabs and devices catch up within a second, and edits made
  offline are sent when the connection returns. A chat of a thousand
  messages opens as fast as a short one.
- **Claude models** (Opus, Fable, Sonnet, Haiku) with a model and effort
  picker, visible reasoning, branches, regenerate, editing sent messages,
  generated titles and a run inspector.
- **Rich answers.** Markdown with highlighted code, tables, math (KaTeX:
  `$$…$$`, `\(…\)`, `\[…\]`) and Mermaid diagrams, rendered as they stream.
- **Tools with approval.** Tools that change something ask the user first,
  unless the user chooses "Bypass". The model can ask the user structured
  questions (`askUser`) and can ask before starting large jobs
  (`requestApproval`).
- **Web search and page reading** (TinyFish). The pages it used show up as
  sources on the answer. It can only read addresses that already appeared
  in the chat.
- **Search** across all of a user's chats (⌘K) with Postgres full-text
  search and highlighted snippets.
- **Feedback.** Users can rate an answer up or down and add a note.
  Admins see the ratings on one page.
- **Export.** Users can download a chat as Markdown, PDF, Word (.docx) or
  HTML from its menu in the sidebar; the last three are one Typst document
  compiled on the server.
- **Memory.** The assistant can save lasting facts about the user and read
  them in new chats; users see, edit, delete and switch it off in Settings.

### Public site

A landing page, a blog and the legal pages, written in MDX in the repository
and served as static pages that score 100 in every Lighthouse category.
Canonical addresses, structured data, social images, sitemaps and a feed for
search; Markdown copies of every page, `llms.txt`, a search endpoint and an
agent skill for AI agents.

### Connections

Users connect outside apps (Gmail, Slack, Google Docs, …) through Composio,
and the chat can then use them. There is a searchable catalogue, connect
and disconnect, and per-user permission modes. Writes ask before they run
and run at most once. Connections are optional: with no key, the feature
does not appear anywhere.

### Attachments

Images, PDFs, Word, PowerPoint, Excel, CSV, text files (JSON, HTML, code
and the like), and audio and video. Each file is identified from its bytes,
not its name, and is converted once at upload into what the model reads:
WebP, PDF or text. Word and PowerPoint files are converted in an isolated
document converter. Recordings are transcribed with Soniox, metered by their
length and charged in credits. Files are stored privately in S3 or R2 and
cleaned up hourly.

### Voice dictation

Live speech-to-text with Soniox. The browser streams audio straight to
Soniox with a single-use key, so neither audio nor transcripts touch the
server. Each session is metered by the time the server measures and
charged in credits.

### Accounts

Better Auth with email and password (including verification and reset),
two-factor (TOTP and backup codes), passkeys, avatars, session management,
optional Google sign-in, Cloudflare Turnstile, rate limits and an audit log.

### Credits and metering

- Every model call, paid tool request and dictation session is metered and
  priced from models.dev. Set a spend limit in each provider's console.
- Users see **credits**, never dollars or token counts. 1 credit is $0.01 of
  marked-up price. Accounts get a sign-up grant (once per mailbox), and
  admins can adjust balances and set the markup.
- The balance is always recomputed from an append-only ledger. There is no
  balance column to drift.
- Users see where their credits went on **Settings → Usage**: per day over
  the last 30 days, and per chat.

### Plans and billing

Three paid plans through Creem (Plus $20, Pro $100, Max $200 a month;
yearly is ten months' price), each a monthly allowance of credits that
does not roll over. Checkout and the card portal are Creem's hosted pages;
upgrades are charged now and prorated, lower plans and cancellations take
effect when the paid period ends. Subscription state is always written
from what Creem says, never from a webhook's payload, so events that
arrive twice, late or out of order change nothing, and a daily sweep
corrects anything a webhook missed. Billing is optional: with no key,
everyone is on the Free plan and nothing about plans appears.

### Admin

- Admins are granted from the CLI only and must have two-step verification
  turned on. Admin power is re-checked from Postgres on every request, and
  the admin area asks for a passkey every 15 minutes.
- The admin area has an overview (users, activity, spend against the caps,
  trends, top spenders) and a users list with search, filters, sorting and
  paging in the URL.
- On a user's page, admins can ban or unban, sign the user out, set a daily
  cap and adjust credits. Every action needs a fresh password check and is
  recorded in the audit log.
- Admins can read a user's chats, read-only. Every read is recorded in the
  audit log before anything is shown.
- Admin pages also cover usage across users, feedback, the audit log and
  the app's switches (sign-ups, chat, credit settings).
- **Analytics** (PostHog, optional): product events, revenue, masked session
  recordings, errors, logs, traces and AI observability. Nothing a user
  writes or reads is sent.
- **Announcements.** An admin publishes one line (info or warning, per
  language, with an optional link) that every signed-in user sees at the
  top of the app until they close it. No redeploy needed.
- **Invite-only launch:** with sign-ups closed, the sign-up page becomes a
  waitlist. Admins invite people from `/admin/waitlist` (one, a selection,
  or a typed address); the invited address, and only it, can create an
  account.
- Non-admins get the ordinary 404 page for every admin URL, and no admin
  code is ever shipped to their browsers.

### Languages

English and Bengali. Every user-facing string is translated, and a test
fails when a key is missing. URLs never carry the language: it comes from a
cookie or the browser's `Accept-Language`.

### UI

shadcn/ui on Base UI, restyled into one design system with light and dark
themes. The `/storyboard` page renders every component and page story on
its own, and the e2e suite fails on any console error or warning in any
story.

### Production

A Docker image, migrations as a one-shot job, and a Compose file for one
server behind Cloudflare. The server shuts down gracefully. A request guard
keeps the Workflow SDK's internal routes closed to everything except the
server's own worker, however the server is reached.

## How the chat works

```mermaid
flowchart LR
  B[Browser] -- POST /api/chat --> S[startChatTurn]
  S -- claims slot, writes run row --> DB[(Postgres)]
  S -- starts --> W[chat-turn workflow]
  W -- "use step" --> M[Model step: Claude, metered]
  W -- "use step" --> T[Tool steps]
  W -- durable stream --> DB
  B <-- stream / reconnect from chunk N --> DB
  K[In-process worker] -- replays after crash --> W
```

A turn is a durable workflow. Steps do the database, network and model
work. The workflow only orchestrates, so the runtime can replay it from
stored history after a restart. The history is sent to Claude byte for byte
as stored, including signed thinking. For the full picture, see
[`docs/architecture.md`](./docs/architecture.md).

## Getting started

**Requirements:** Node.js 24.15+, pnpm (pinned in `package.json`; run
`npm install -g pnpm@11.10.0` if you don't have it), and Docker.

```bash
pnpm install                  # also installs the git hooks
cp .env.example .env.local    # then fill in the values it marks
pnpm services:up              # Postgres, S3 (RustFS), Mailpit, document converter
pnpm db:setup                 # migrations + the durable workflow tables
pnpm dev                      # http://localhost:3000
```

In `.env.local`, generate `BETTER_AUTH_SECRET`, `TOOL_APPROVAL_SECRET` and
the key in `WORKFLOW_POSTGRES_ENCRYPTION_KEYS` with
`openssl rand -base64 32`. All the other values already match the local
services. Sign up at `/sign-up`. The verification email arrives in Mailpit
at <http://127.0.0.1:54333>.

### No API key needed to start

`.env.example` sets `AI_MOCK=true`, so answers come from a scripted mock
that is shaped like Claude's stream, and the web tools and dictation use
fixtures. To see a particular state, put a trigger in a message:

| Trigger                                         | Shows                                    |
| ----------------------------------------------- | ---------------------------------------- |
| `mock:markdown`, `mock:math`, `mock:long`       | Rich, math and long answers              |
| `mock:tool`, `mock:approval`, `mock:permission` | Tool calls and approvals                 |
| `mock:question`                                 | The model asking the user questions      |
| `mock:search`                                   | Web search with sources                  |
| `mock:slow`                                     | A ~20 s answer, to try stop and reload   |
| `mock:rate-limit`, `mock:overloaded`, …         | Provider errors (full list in AGENTS.md) |
| `mock:connect`, `mock:integration`              | Connections (with `COMPOSIO_MOCK=true`)  |
| `mock:server:<tool>`                            | A tool of an MCP server you added        |

### Using real Claude

Set `ANTHROPIC_API_KEY`, `TINYFISH_API_KEY` (for web search) and
`AI_MOCK=false` in `.env.local`, then restart `pnpm dev`. To route calls
through a proxy such as Cloudflare AI Gateway, set `APP_ANTHROPIC_BASE_URL`.

> [!IMPORTANT]
> The app ignores `ANTHROPIC_BASE_URL` on purpose, because coding agents
> export that variable for their own proxy. Also, this repository's tests
> have never run against the real API. Before relying on it, work through
> "Never run against real Claude" in
> [`docs/architecture.md`](./docs/architecture.md).

### Becoming an admin

```bash
pnpm admin:grant you@example.com   # an existing, verified account
```

Then turn on two-step verification, open `/admin` and add a passkey there.
For a ready-made dev dataset, run `pnpm admin:seed`. It prints a seeded
admin's password and TOTP secret; add a passkey for it at `/admin` after
signing in (a password manager, the device's own, or Chrome DevTools'
WebAuthn panel).

After pulling changes, run `pnpm db:migrate`.

## Configuration

Every variable is declared and validated in [`src/env.ts`](./src/env.ts)
and documented in [`.env.example`](./.env.example). The optional features
switch on with their keys:

| Feature         | Variables                                                      | When unset                                 |
| --------------- | -------------------------------------------------------------- | ------------------------------------------ |
| Claude          | `ANTHROPIC_API_KEY`, `APP_ANTHROPIC_BASE_URL`                  | Required unless `AI_MOCK=true`             |
| Web search      | `TINYFISH_API_KEY`                                             | Required unless `AI_MOCK=true`             |
| Speech to text  | `SONIOX_API_KEY`, `SONIOX_REGION`                              | No microphone button, no audio or video    |
| Connections     | `COMPOSIO_API_KEY` (or `COMPOSIO_MOCK=true`)                   | No apps to connect                         |
| Own MCP servers | `MCP_SERVERS_ENABLED` (on unless `false`)                      | On                                         |
| Plans           | `CREEM_API_KEY`, `CREEM_WEBHOOK_SECRET` (or `CREEM_MOCK=true`) | Everyone on the Free plan, no billing page |
| Google sign-in  | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`                     | Email, password and passkeys only          |
| Storyboard      | `ENABLE_STORYBOARD`                                            | Off in production builds                   |

App limits (rates, concurrency, sizes, credit defaults) are
constants in [`src/lib/ai/limits.ts`](./src/lib/ai/limits.ts) and
[`src/lib/attachments/limits.ts`](./src/lib/attachments/limits.ts).

## Scripts

| Command                                      | What it does                                                                                                                                                   |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`                                   | Development server (loads the request guard, `src/request-guard/`).                                                                                            |
| `pnpm build`                                 | Production build (validates env vars and types).                                                                                                               |
| `pnpm start`                                 | Serve the production build (with the request guard).                                                                                                           |
| `pnpm check`                                 | Lint, typecheck, knip, unit tests.                                                                                                                             |
| `pnpm lint` / `lint:fix`                     | Biome lint and format check / apply safe fixes.                                                                                                                |
| `pnpm format`                                | Format everything with Biome.                                                                                                                                  |
| `pnpm typecheck`                             | Generate route types and run `tsc`.                                                                                                                            |
| `pnpm knip`                                  | Find unused files, exports and dependencies.                                                                                                                   |
| `pnpm licenses:check`                        | Check production dependencies against the license policy (`scripts/license-policy.mts`).                                                                       |
| `pnpm test` / `test:watch`                   | Unit tests (Vitest).                                                                                                                                           |
| `pnpm test:coverage`                         | Unit tests with coverage; fails below the thresholds in `vitest.config.mts`.                                                                                   |
| `pnpm test:integration`                      | Integration tests against the compose services.                                                                                                                |
| `pnpm test:e2e`                              | Build if anything changed, start on port 3939, run Playwright (`pnpm exec playwright install chromium` once).                                                  |
| `HEAVY_QUEUE=off pnpm <command>`             | Don't wait: `build`, `test:e2e` and `test:integration` otherwise run only as many at once as the machine has room for, across checkouts (`scripts/queue.mts`). |
| `HEAVY_QUEUE=off pnpm <command>`             | Don't wait: `build`, `test:e2e` and `test:integration` otherwise run only as many at once as the machine has room for, across checkouts (`scripts/queue.mts`). |
| `pnpm services:up` / `down` / `reset`        | Start, stop, or delete (with data) the local services.                                                                                                         |
| `pnpm db:setup` / `db:migrate`               | Apply pending migrations and the workflow tables bootstrap. Idempotent.                                                                                        |
| `pnpm db:generate --name <change>`           | Write a migration for a schema change (AGENTS.md, "Database changes").                                                                                         |
| `pnpm db:check [<base>]`                     | Check the migration journal; with a base commit, that its migrations are unchanged.                                                                            |
| `pnpm db:studio`                             | Browse the database (Drizzle Studio).                                                                                                                          |
| `pnpm prices:sync`                           | Refresh the bundled models.dev price snapshot.                                                                                                                 |
| `pnpm chat:crash-test [n]`                   | Kill a production server mid-answer `n` times and check each answer recovers (after `build`).                                                                  |
| `pnpm perf` / `perf:compare <a> <b>`         | Benchmark the chat on a production build; compare two runs (`perf/README.md`).                                                                                 |
| `pnpm perf:load`                             | How many answers one server streams at once (`perf/load/README.md`).                                                                                           |
| `pnpm usage:seed <email> [days \| --remove]` | Fill a user's usage with sample data.                                                                                                                          |
| `pnpm admin:grant` / `revoke` / `list`       | Manage admins (docs/deployment.md, section 13).                                                                                                                |
| `pnpm admin:seed [--users N \| --remove]`    | Seed the dev database with users, activity, bans and an admin.                                                                                                 |
| `pnpm ui:add <name>`                         | Add a shadcn/ui component (then restyle it to the design system).                                                                                              |

## Project layout

```
src/
├─ app/[locale]/        Pages: (app) chat, connections, settings · (auth) · (admin) · storyboard
├─ app/api/             Route handlers (chat, streams, attachments, dictation, connections, billing, admin)
├─ workflows/           The durable chat turn ("use workflow")
├─ lib/
│  ├─ ai/               Chat turn, model, metering, tools, mock model, limits
│  ├─ auth/             Sessions, route and action wrappers, client IP
│  ├─ admin/            Admin reads and audited mutations
│  ├─ credits/          Credit maths and balance
│  ├─ billing/          Plans, the Creem client, subscription sync, monthly credits
│  ├─ attachments/      Detection, conversion, limits
│  ├─ connections/      Composio backend and catalogue
│  ├─ dictation/        Soniox sessions and metering
│  ├─ transcription/    Audio and video attachments: upload, worker, transcript
│  ├─ sync/             The browser's copy of the chats: change feed, queued edits, client engine
│  └─ feedback/         Ratings store and actions
├─ components/          UI (ui/ is the design system), chat, admin, settings, …
├─ db/schema/           Drizzle tables, one file per feature
├─ i18n/                Locales, page routes, messages (en, bn)
├─ request-guard/       Node preload that closes the workflow routes
├─ stories/             Storyboard stories
├─ env.ts               The only reader of process.env
└─ proxy.ts             Locale rewrites, sign-in redirects, admin 404
drizzle/                Generated migrations (committed)
e2e/ · integration/     Playwright and integration suites
perf/                   Benchmark harness for the chat UI (pnpm perf), load test (pnpm perf:load)
patches/                Fixes applied to installed packages (pnpm patchedDependencies)
deploy/ · docs/         Production Compose file and documentation
```

## Quality gates

- **On commit:** Lefthook runs Biome on the staged files (format and lint).
- **On push:** typecheck, knip, and unit tests.
- **Before pushing a change to routes, rendering, config or the schema:**
  `pnpm build`, `pnpm test:e2e`, `pnpm test:integration`, `pnpm db:check`
  and `pnpm db:generate` (it must produce no new migration).
- **CI** ([`.github/workflows/ci.yml`](./.github/workflows/ci.yml)) runs on
  every pull request and push to `main`, and weekly: lint, typecheck, knip,
  unit tests with coverage thresholds, dependency licenses and advisories,
  secret scanning over the whole history, workflow and Dockerfile linting,
  migrations against an empty database, integration tests, the production
  build, the end-to-end suite (six shards, plus the app-wide switch tests
  on a server of their own), and the Docker images built, booted, and
  scanned. CodeQL analyses every pull request. One check,
  `CI passed`, gates merging and deploying
  ([CONTRIBUTING.md](./CONTRIBUTING.md#what-ci-checks) lists what fails each
  job).

The bar is zero errors and zero warnings. Fix the cause; don't suppress the
warning.

## Deploying

[`docs/deployment.md`](./docs/deployment.md) walks through the Docker
images, environment, Cloudflare (proxy, Turnstile, R2), email through
Resend, migrations, retention, running more than one instance, spend
reconciliation, admins, dictation and connections. It ends with a go-live
checklist.

## Starting a new project from this template

1. Rename the package in `package.json` and the compose project in
   `docker-compose.yml` and `deploy/docker-compose.production.yml`. Then
   update `src/config/site.ts`, and rewrite the landing page's text
   (`src/i18n/messages/*/marketing.json`), the posts in `src/content/blog/`
   and the legal pages in `src/content/legal/`.
2. Replace the welcome in `src/app/[locale]/(app)/page.tsx`,
   `src/app/favicon.ico`, and the system prompt in
   `src/lib/ai/chat/system-prompt.ts`.
3. Review the limits in `src/lib/ai/limits.ts` and the models in
   `src/lib/ai/models.ts`.
4. Replace or remove the example tools in `src/lib/ai/tools/`.
5. Add each new environment variable to `src/env.ts` and `.env.example`.
6. Keep `drizzle/` as it is: new tables go in new migrations on top.
7. Make the repository yours: the copyright line in `LICENSE` (or another
   license), `.github/CODEOWNERS`, the repository links in `SECURITY.md`,
   `CODE_OF_CONDUCT.md`, `.github/ISSUE_TEMPLATE/config.yml` and the badges
   above. Then run `scripts/github-settings.sh` once to protect `main`.
8. Deploy with `docs/deployment.md`. With continuous deployment, keep the
   deploy secrets in a GitHub environment that only `main` can use (section
   18): in the repository's own secrets, any branch could read them.

## Documentation

- [`docs/architecture.md`](./docs/architecture.md): how the durable chat
  works, plus admin, credits, connections, attachments, web search, search,
  languages, dictation, and the known limits.
- [`docs/deployment.md`](./docs/deployment.md): running it in production.
- [`AGENTS.md`](./AGENTS.md): the rules for changing the code, for people
  and coding agents alike.

## Contributing, security and license

- [CONTRIBUTING.md](./CONTRIBUTING.md): setting up, the checks a pull request
  must pass, and how changes are merged.
- [SECURITY.md](./SECURITY.md): report vulnerabilities privately, never in a
  public issue.
- [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).
- Licensed under the [MIT License](./LICENSE). Third-party material and its
  licenses: [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).
