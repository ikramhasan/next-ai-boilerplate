# Next AI Boilerplate

The starting point for AI SaaS products: accounts, a durable Claude chat
with usage and cost tracking, file attachments, and the path to a production
deployment, built strictly (zero warnings, typed end to end, tested).

## What's included

- **Accounts** (Better Auth): email and password with verification, password
  reset, two-factor (TOTP and backup codes), passkeys, avatars, session
  management, optional Google sign-in, Cloudflare Turnstile, rate limits, an
  audit log.
- **Durable Claude chat** (AI SDK 7 on the Workflow SDK's Postgres World):
  every answer is a workflow run that survives reloads, closed tabs, the stop
  button and server crashes. Branches, regenerate, model and effort picker,
  reasoning, tools with approval, a run inspector, titles.
- **Usage and cost:** every model call metered and priced (models.dev),
  per-user and global daily spend caps. Usage, cost and run traces are
  admin-only.
- **Admin:** CLI-granted admins (two-step verification required) with an
  admin area (`/admin`): an overview (users, activity, spend against the
  caps, trends, top spenders), a users list with URL-driven search, filters,
  sorting and paging, each account's usage, runs, sessions and admin history
  with ban / unban / sign out / daily cap (password-confirmed, audited),
  usage across users, the audit log, and the sign-up and chat switches.
- **Attachments:** images, PDFs, Word, PowerPoint, Excel, CSV and text
  files, identified from their bytes and turned once, at upload, into what
  the model reads (Word and PowerPoint become PDFs in an isolated document
  converter); stored in S3 or R2, served privately, cleaned up hourly.
- **UI:** shadcn/ui on Base UI restyled as one design system, with a
  storyboard of every component and page.
- **Production:** a Docker image, migrations as a one-shot job, a Compose
  file for one server behind Cloudflare, graceful shutdown, and a request
  guard that keeps the Workflow SDK's internal routes closed to everything
  but the server's own worker however the server is reached.

**Stack:** Next.js 16 (App Router, Cache Components, React Compiler, typed
routes) · React 19 · TypeScript (strict) · Tailwind CSS v4 · Drizzle on
Postgres 18 · Better Auth · AI SDK 7 · Workflow SDK · Biome · Vitest ·
Playwright · knip · Lefthook · GitHub Actions.

Docs: [`docs/architecture.md`](./docs/architecture.md) (how the durable chat
works, known limits, what to check with a real Claude key),
[`docs/deployment.md`](./docs/deployment.md) (production),
[`AGENTS.md`](./AGENTS.md) (the rules for changing the code, for people and
coding agents).

## Getting started

Requires Node.js 24.15+, pnpm (the version is pinned in `package.json`;
`npm install -g pnpm@11.10.0` if you don't have it) and Docker.

```bash
pnpm install                  # also installs the git hooks
cp .env.example .env.local    # then fill in the values it marks
pnpm services:up              # Postgres, S3, Mailpit, document converter
pnpm db:setup                 # migrations + the durable workflow tables
pnpm dev                      # http://localhost:3000
```

In `.env.local`, generate `BETTER_AUTH_SECRET`, `TOOL_APPROVAL_SECRET` and
the key in `WORKFLOW_POSTGRES_ENCRYPTION_KEYS` with `openssl rand -base64 32`.
Everything else matches the local services. Sign up at
`/sign-up`; the verification email lands in Mailpit at
http://127.0.0.1:54333.

**The mock model.** `.env.example` starts with `AI_MOCK=true`: answers come
from a scripted mock shaped like Claude's stream, no key needed. Put a
trigger in a message to see a state: `mock:markdown`, `mock:tool`,
`mock:approval`, `mock:permission`, `mock:question`, `mock:search`, `mock:slow`,
`mock:refusal`, `mock:rate-limit`, and more (the list is in AGENTS.md).

**A real Claude key.** Set `ANTHROPIC_API_KEY`, `TINYFISH_API_KEY` (the chat's
web search, from agent.tinyfish.ai/api-keys) and `AI_MOCK=false` in
`.env.local`, then restart `pnpm dev`. Optionally `APP_ANTHROPIC_BASE_URL` for a
proxy such as Cloudflare AI Gateway (not `ANTHROPIC_BASE_URL`: the app ignores
that name, which coding agents export for their own proxy). The real API has
never been exercised by this repository's tests: work through "Never run
against real Claude" in `docs/architecture.md`.

After pulling changes, run `pnpm db:migrate`. A local database created with
the old `db:push` needs `pnpm db:baseline` once.

## Scripts

| Command                                      | What it does                                                                                                  |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`                                   | Development server (loads the request guard, `src/request-guard/`).                                           |
| `pnpm build`                                 | Production build (validates env vars and types).                                                              |
| `pnpm start`                                 | Serve the production build (with the request guard).                                                          |
| `pnpm check`                                 | Everything CI checks except the build: lint, typecheck, knip, unit tests.                                     |
| `pnpm lint` / `lint:fix`                     | Biome lint and format check / apply safe fixes.                                                               |
| `pnpm format`                                | Format everything with Biome.                                                                                 |
| `pnpm typecheck`                             | Generate route types and run `tsc`.                                                                           |
| `pnpm knip`                                  | Unused files, exports and dependencies.                                                                       |
| `pnpm test` / `test:watch`                   | Unit tests (Vitest).                                                                                          |
| `pnpm test:integration`                      | Integration tests against the compose services.                                                               |
| `pnpm test:e2e`                              | Build, start on port 3939, run Playwright (`pnpm exec playwright install chromium` once).                     |
| `pnpm services:up` / `down` / `reset`        | Start, stop, or delete (with data) the local services.                                                        |
| `pnpm db:setup`                              | First-time database setup (same as `db:migrate`).                                                             |
| `pnpm db:migrate`                            | Apply pending migrations and the workflow tables bootstrap. Idempotent.                                       |
| `pnpm db:generate --name <change>`           | Write a migration for a schema change (AGENTS.md, "Database changes").                                        |
| `pnpm db:baseline`                           | Adopt a database created by `db:push` before migrations existed (once).                                       |
| `pnpm db:studio`                             | Browse the database (Drizzle Studio).                                                                         |
| `pnpm prices:sync`                           | Refresh the bundled models.dev price snapshot.                                                                |
| `pnpm chat:crash-test [n]`                   | Kill a production server mid-answer `n` times and check each answer recovers (after `pnpm build`; not in CI). |
| `pnpm usage:seed <email> [days \| --remove]` | Fill a user's usage with sample data (shown on their `/admin/users/<id>` page).                               |
| `pnpm admin:grant <email>`                   | Make an existing, verified account an admin (`admin:revoke`, `admin:list`; docs/deployment.md section 13).    |
| `pnpm admin:seed [--users N \| --remove]`    | Seed the dev database with users, activity, bans and an admin (prints its password and TOTP secret).          |
| `pnpm ui:add <name>`                         | Add a shadcn/ui component (then restyle it).                                                                  |

## Quality gates

- **On commit:** Biome formats and lints staged files (Lefthook).
- **On push:** typecheck, knip, and unit tests.
- **In CI:** all of the above, a check that migrations match the schema, a
  production build, the integration tests and the Playwright suite.

## Starting a new project from this template

1. Rename the package in `package.json`, the compose project in
   `docker-compose.yml` and `deploy/docker-compose.production.yml`, and set
   `src/config/site.ts`.
2. Replace `src/app/[locale]/(app)/page.tsx`'s welcome, `src/app/favicon.ico`, and the
   system prompt in `src/lib/ai/chat/system-prompt.ts`.
3. Review the limits in `src/lib/ai/limits.ts` (spend caps, rate, sizes) and
   the models in `src/lib/ai/models.ts`.
4. Replace or remove the example tools (`src/lib/ai/tools/`).
5. Add each new environment variable to `src/env.ts` and `.env.example`.
6. Keep `drizzle/` as is: new tables are new migrations on top.
7. Deploy with `docs/deployment.md`.

Conventions for humans and coding agents live in [`AGENTS.md`](./AGENTS.md).
