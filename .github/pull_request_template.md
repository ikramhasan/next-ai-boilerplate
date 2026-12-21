## What changed and why

<!-- The title becomes the squash commit's subject: one sentence that says what changed. -->

## How it was checked

- [ ] `pnpm check`
- [ ] `pnpm test:integration` (server code, database, auth, billing)
- [ ] `pnpm test:e2e` (routes, rendering, config)
- [ ] In a browser: light and dark, mobile and desktop, English and Bengali, no console errors (UI changes)

## Screenshots

<!--
Required when the change touches anything a user sees; delete this section otherwise.
Show every screen the change affects, on desktop and on mobile (a phone-width viewport,
e.g. 390 px), after the change (and before, when something changed rather than appeared).

The gh CLI attaches images and videos itself: `gh pr create` and `gh pr edit` take
`--attach <path>` (repeatable, up to 50 files; alt text after `#`):

  gh pr edit --attach './desktop.png#Settings, desktop' --attach './mobile.png#Settings, mobile'

A reference in the body such as `![Settings, desktop](./desktop.png)` is rewritten to
the uploaded file, so the images can sit in the table below.
-->

| Desktop | Mobile |
| ------- | ------ |
|         |        |

## Rules this touches

<!-- AGENTS.md sections this change is bound by (for example "Admin", "Database changes", "Durable chat runs"), or "none". -->
