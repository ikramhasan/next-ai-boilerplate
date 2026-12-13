# Next AI Boilerplate

A strict, batteries-included foundation for AI SaaS products.

**Stack:** Next.js 16 (App Router, Cache Components, React Compiler, typed routes) · React 19 · TypeScript (strict) · Tailwind CSS v4 · shadcn/ui (all components, Base UI primitives) · Zod-validated env · Biome · Vitest + Testing Library · Playwright · knip · Lefthook · GitHub Actions.

## Getting started

Requires Node.js 24.15+ and pnpm (the version is pinned in `package.json`; run `corepack enable` if you don't have it).

```bash
pnpm install          # also installs the git hooks
cp .env.example .env.local   # then fill in the secrets it marks
pnpm services:up      # Postgres, S3 (RustFS) and Mailpit in Docker
pnpm db:setup         # app tables + the durable workflow tables
pnpm dev              # http://localhost:3000
```

`pnpm db:setup` is safe to run again; run it after pulling schema changes.

## Scripts

| Command                | What it does                                                                                |
| ---------------------- | ------------------------------------------------------------------------------------------- |
| `pnpm dev`             | Start the dev server.                                                                       |
| `pnpm build`           | Production build (also validates env vars and types).                                       |
| `pnpm start`           | Serve the production build.                                                                 |
| `pnpm check`           | Everything CI checks except the build: lint, typecheck, knip, tests.                        |
| `pnpm lint`            | Biome lint + format check. `pnpm lint:fix` applies safe fixes.                              |
| `pnpm typecheck`       | Generate route types and run `tsc`.                                                         |
| `pnpm knip`            | Find unused files, exports, and dependencies.                                               |
| `pnpm test`            | Unit tests (Vitest). `pnpm test:watch` for watch mode.                                      |
| `pnpm test:e2e`        | Build, start, and run Playwright against it (`pnpm exec playwright install chromium` once). |
| `pnpm ui:add`          | Add a shadcn/ui component.                                                                  |
| `pnpm db:setup`        | `db:push` (app tables) then `db:workflow` (the Workflow SDK's Postgres World tables).       |
| `pnpm chat:crash-test` | Kill the production server mid-answer and check the chat recovers (not part of CI).         |

## Quality gates

- **On commit:** Biome formats and lints staged files (Lefthook).
- **On push:** typecheck, knip, and unit tests.
- **In CI:** all of the above, plus a production build and the Playwright suite.

## Starting a new project from this template

1. Rename the package in `package.json` and update `src/config/site.ts`.
2. Set `NEXT_PUBLIC_APP_URL` in your hosting provider.
3. Replace `src/app/page.tsx` and `src/app/favicon.ico`.
4. Declare every new env var in `src/env.ts` and `.env.example`.

Conventions for humans and coding agents live in [`AGENTS.md`](./AGENTS.md).
