# Contributing

Thanks for helping. Bug reports, fixes and improvements are welcome. Before
you build something large, open an issue so we can agree on the approach.

Security problems go through [SECURITY.md](./SECURITY.md), never a public
issue.

## Setting up

You need Node.js 24 (`.node-version`), pnpm (the version in `package.json`'s
`packageManager`; `corepack enable` picks it up) and Docker.

```bash
pnpm install            # also installs the git hooks (Lefthook)
cp .env.example .env.local
pnpm services:up        # Postgres, S3, Mailpit, the document converter
pnpm db:setup
pnpm dev
```

[README.md](./README.md#getting-started) has the details. `AI_MOCK=true` (the
default in `.env.example`) runs the whole app without an API key.

## How the code is written

[AGENTS.md](./AGENTS.md) holds the rules for changing this codebase, for
people and coding agents alike: conventions, security boundaries, database
changes, durable chat runs, UI and languages. Read the sections your change
touches; a pull request that breaks one of them is sent back.

[docs/architecture.md](./docs/architecture.md) explains how the parts work.

## Before you open a pull request

```bash
pnpm check              # lint, typecheck, knip, unit tests
pnpm test:integration   # needs `pnpm services:up`
pnpm test:e2e           # builds, then runs Playwright on port 3939
```

If you changed the schema: `pnpm db:generate --name <change>`, commit the
migration, and `pnpm db:check` (a second `pnpm db:generate` must produce
nothing). If you changed the Dockerfile:
`scripts/smoke-test-image.sh <app image> <migrate image>` after building both
targets.

The bar is zero errors and zero warnings, in the tools and in the browser
console. Fix the cause; don't suppress the warning.

## What CI checks

Every pull request runs [`.github/workflows/ci.yml`](./.github/workflows/ci.yml)
and [CodeQL](./.github/workflows/codeql.yml). It needs no secrets, so pull
requests from forks get exactly the same checks. One check, **CI passed**, is
required to merge, and it is green only when every job is.

| Job                                     | What fails it                                                                                                                                                                                                 |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint and format                         | Any Biome error or warning, or unformatted code                                                                                                                                                               |
| Typecheck                               | Any TypeScript error (strict)                                                                                                                                                                                 |
| Unused files, exports and dependencies  | Anything knip finds                                                                                                                                                                                           |
| Unit tests                              | A failing test, or coverage below the thresholds in `vitest.config.mts`                                                                                                                                       |
| Dependencies                            | A production dependency outside the license policy (`pnpm licenses:check`), a known advisory (`pnpm audit`); a `package.json` change without its lockfile fails every job at install                          |
| Secrets                                 | gitleaks finding a credential anywhere in the history                                                                                                                                                         |
| Workflows, Dockerfile and shell scripts | actionlint, zizmor (workflow security), hadolint, shellcheck                                                                                                                                                  |
| Migrations                              | Migrations that don't apply to an empty database, or twice; a schema change without its migration; an edited or reordered migration from the base branch                                                      |
| Integration tests                       | A failing test against real Postgres, S3, Mailpit and the converter                                                                                                                                           |
| Production build                        | A build error or warning                                                                                                                                                                                      |
| End-to-end                              | A Playwright test that fails three times in a row (a test that passes on a retry is reported as flaky in the summary)                                                                                         |
| Docker images                           | An image that does not build, migrate, become ready, run as non-root and shut down cleanly; a backup that does not restore (`scripts/test-backup-image.sh`); a fixable high or critical vulnerability (Trivy) |
| Dependency review                       | A pull request that adds a dependency with a known vulnerability                                                                                                                                              |

The end-to-end shards are split by how long each test took
(`e2e/timings.json`), so they finish together. A new test needs no entry. When
the shards drift apart, download `results.json` from a few runs'
`playwright-report` artifacts and run `pnpm e2e:timings <results.json>...`.

Merging is squash-only: the pull request's title becomes the commit, so write
it as a sentence that says what changed ("Let users choose the dictation
microphone"). Its description becomes the commit body.

## Licensing

By contributing, you agree that your contribution is licensed under the
project's [MIT License](./LICENSE). Material copied from elsewhere must carry
a compatible license and be listed in
[THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).

## For maintainers

- `scripts/github-settings.sh` applies the repository settings and the `main`
  ruleset (`.github/rulesets/main.json`). Run it once for a new repository,
  and again after changing the ruleset.
- Dependabot ([`.github/dependabot.yml`](./.github/dependabot.yml)) updates
  npm packages, actions, the Docker base image and the compose images. The
  CLI tools CI downloads (gitleaks, actionlint, hadolint, zizmor, Trivy) are
  pinned by version and checksum in `ci.yml`: update those by hand.
- Deploys run from CI after `CI passed` on `main`
  ([docs/deployment.md](./docs/deployment.md), "Continuous deployment").
