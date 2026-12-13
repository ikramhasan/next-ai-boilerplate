<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## How to work

- **Make the best decision for the app, not just the literal request.** Treat the user's suggestions as input, not gospel. If you see a better approach, such as a different design, a library, or new infrastructure like Redis or a queue, recommend it and explain the tradeoff before building. Push back when you think the user is wrong. Then let them decide; don't silently substitute your plan for theirs.
- **Verify your work in a real browser.** This is not optional. Passing tests and typechecks don't prove a change works. Run the app (`pnpm dev`), open the affected page or story, and use it: click through the flow, check light and dark mode and mobile and desktop widths, and watch the console for errors and warnings. If you can't verify in a browser for any reason (no browser tool, the app won't start, it needs credentials or a service you don't have), tell the user plainly what you couldn't check and why. Never imply something was verified when it wasn't.
- **Zero errors, zero warnings.** Run `pnpm check` (lint, typecheck, knip, unit tests) before you're done. If you touched routes, rendering, or config, also run `pnpm build` and `pnpm test:e2e`. Fix the cause instead of suppressing it.

## Stack

Next.js 16 (App Router, Cache Components, React Compiler) · React 19 · TypeScript (strict) · Tailwind CSS v4 · shadcn/ui on Base UI · Biome · Vitest · Playwright (`e2e/`) · pnpm.

## Conventions

- `src/env.ts` is the only place that reads `process.env`. Add new variables to its schema and to `.env.example`.
- Named exports only, except where Next.js requires a default export. No barrel files. Kebab-case file names.
- Server Components by default; put `"use client"` on the smallest leaf that needs it. Add `import "server-only"` to modules holding secrets.
- The React Compiler is on: no `useMemo`/`useCallback`/`memo` unless profiling shows a need.
- Cache Components is on: read `node_modules/next/dist/docs/app/getting-started/caching.md` before changing data fetching.
- pnpm enforces a minimum release age on new packages. Pick an older version instead of adding exclusions.

## UI

- **Use our design system.** Components live in `src/components/ui`; tokens, utilities, and motion live in `src/app/globals.css`. Use those tokens instead of raw colors or one-off shadows and radii, and make new components match the existing ones.
- Components are shadcn/ui on **Base UI**, not Radix: compose with the `render` prop, not `asChild`.
- Add a component with `pnpm ui:add <name>`, then restyle it to the design system. Never re-run `shadcn add` for an existing component (or pass `--overwrite`): they were restyled by hand.
- **Every new component gets stories** in the storyboard (below).
- **For any UI work, use the design skills** in `.agents/skills/`: always `make-interfaces-feel-better` and `emil-design-eng`, `break-ui` to stress-test with worst-case data, and the others where they apply (`animate`, `review-animations`, `interrupt-ui`, `fix-layout-shift`, `mobile-native`, …).

## Storyboard

`/storyboard` renders every component and page story in isolation. `/storyboard/view/<slug>?story=<story-slug>` shows a single story with no chrome. It's always on in development; production builds include it only with `ENABLE_STORYBOARD=true`.

- A story file is `src/stories/{components,pages}/<slug>.stories.tsx` exporting `stories: StoryFile`. Register it in `src/stories/manifest.ts` and `src/stories/registry.ts`.
- Stories are server-rendered: touch browser-only APIs only in effects or handlers. Never import `registry.ts` or a story file from a Server Component.
- `e2e/storyboard.spec.ts` fails on any console error or warning in any story.
