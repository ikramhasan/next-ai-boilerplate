<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Project conventions

Next.js 16 (App Router, Cache Components, React Compiler) · React 19 · TypeScript (strict) · Tailwind CSS v4 · shadcn/ui on Base UI · Biome · Vitest · Playwright · pnpm.

### Before you say you're done

Run `pnpm check` (lint, typecheck, knip, unit tests). If you touched routes, rendering, or config, also run `pnpm build` and `pnpm test:e2e`. The bar is zero errors **and zero warnings**: fix the cause, don't suppress it. A `biome-ignore` needs a reason that would convince a reviewer.

### Layout

| Path                  | What goes there                                                                                   |
| --------------------- | ------------------------------------------------------------------------------------------------- |
| `src/app/`            | Routes and Next.js file conventions only. Keep route files thin; move logic out.                  |
| `src/components/`     | App components (`theme-toggle.tsx`, `providers.tsx`, …). Group by feature once there are several. |
| `src/components/ui/`  | shadcn/ui components. **Generated** (see below).                                                  |
| `src/hooks/`          | React hooks (`use-*.ts`).                                                                         |
| `src/lib/`            | Framework-agnostic logic and utilities.                                                           |
| `src/config/`         | Static, non-secret configuration (`site.ts`).                                                     |
| `src/env.ts`          | The only place that reads `process.env`.                                                          |
| `src/stories/`        | Storyboard stories (`components/*.stories.tsx`, `pages/*.stories.tsx`). See "Storyboard" below.   |
| `e2e/`                | Playwright tests (`*.spec.ts`), run against a production build.                                   |
| `src/**/*.test.ts(x)` | Vitest unit tests, colocated with the code they test.                                             |

### Rules (most are enforced by Biome, TypeScript, or knip)

- **Environment variables:** import `env` from `@/env`; never read `process.env` directly. Add new variables to the schema in `src/env.ts` and to `.env.example`.
- **Exports:** named exports only. Default exports are allowed only where Next.js requires them (`page`, `layout`, `route`, …, and config files). No barrel files (`index.ts` re-exports).
- **Files:** kebab-case file names.
- **Types:** no `any`, no non-null assertions (`!`). `noUncheckedIndexedAccess` is on, so handle `undefined` from indexed access.
- **Server vs. client:** Server Components by default. Put `"use client"` on the smallest leaf that needs interactivity. Add `import "server-only"` (install `server-only`) to modules that must never reach the browser (secrets, DB, AI provider keys).
- **Memoization:** the React Compiler is on. Don't add `useMemo`/`useCallback`/`memo` for performance unless profiling shows a need.
- **Data and caching:** Cache Components is on. Cache with `"use cache"` + `cacheLife`/`cacheTag`, and wrap request-time data in `<Suspense>`. Read `node_modules/next/dist/docs/app/getting-started/caching.md` before changing data fetching.
- **Links:** `typedRoutes` is on, so `href`s are type-checked. Use `next/link`, not `<a>`, for internal navigation.
- **Dead code:** knip fails on unused files, exports, and dependencies. Delete instead of commenting out.
- **Dependencies:** pnpm only. pnpm enforces a minimum release age on new packages; don't add `minimumReleaseAgeExclude` entries to get around it, pick an older version instead.

### UI

- Use shadcn/ui components from `@/components/ui` before writing your own. They are built on **Base UI**, not Radix: compose with the `render` prop (`<DialogTrigger render={<Button />} />`), not `asChild`.
- Add components with `pnpm ui:add <name>`, then run `pnpm lint:fix` to format them. A newly added component arrives in stock shadcn style: restyle it to the HeroUI look (below) and give it stories.
- **Never re-run `shadcn add` for a component that already exists** (and never pass `--overwrite`): every file in `src/components/ui/` has been restyled by hand, and regenerating it discards that.
- `src/components/ui/**` and the shadcn-generated helpers (`src/hooks/use-mobile.ts`, `src/hooks/use-highlighted-code.ts`, `src/lib/highlighter.tsx`, `src/lib/utils.ts`) are formatted but **not linted**, because `shadcn add` regenerates them. Customize them deliberately; wrap them in `src/components/` when the change is app-specific.
- Toasts: `toast.add({ title, description, type })` from `@/components/ui/toast` (Base UI toast manager; `<Toaster>` is mounted in `providers.tsx`).
- Theme: `useTheme()` from `@/hooks/use-theme`. The inline script in `src/lib/theme.ts` applies the `dark` class before first paint. Style dark mode with Tailwind's `dark:` variant.
- Design and animation skills are available in `.agents/skills/` (for example `emil-design-eng`, `make-interfaces-feel-better`, `animate`).

### Design system (HeroUI look)

The components look and move like [HeroUI v3](https://heroui.com/docs/react/components) / [HeroUI Pro](https://heroui.pro/docs/react/components). All tokens, utilities, and motion live in `src/app/globals.css`:

- **Tokens** follow HeroUI's default theme under shadcn names. HeroUI's `accent` (brand blue) is our `primary`, and HeroUI's `muted` (a text color) is our `muted-foreground`. Our `accent` and `muted` keep their shadcn meaning (neutral hover/background). Everything else uses HeroUI names: `surface*`, `overlay`, `default*`, `field*`, `success`/`warning`/`danger` (+ `-soft`, `-hover`), `separator`, `fill`, `backdrop`, `shadow-surface`/`shadow-overlay`/`shadow-field`, `rounded-field`, and the `ease-*` curves. Use these instead of raw colors or one-off shadows and radii.
- **Surfaces:** the page is `bg-background` (light grey). Cards and containers are `bg-surface shadow-surface`, popups are `bg-overlay shadow-overlay`, and fields are `bg-field shadow-field rounded-field` with no border.
- **States:** `focus-visible:focus-ring` (controls), `focus-visible:focus-field-ring` (fields), `invalid-field-ring`, `disabled:status-disabled`.
- **Overlay motion:** `motion-popup` (popover, menu, tooltip), `motion-listbox` (select, combobox), `motion-dialog` + `motion-backdrop` (dialogs), `motion-drawer` (sheets). They animate opacity and transform only, from Base UI's `data-open`/`data-closed`/`data-side`. Don't use tw-animate-css-style classes (`animate-in`, `zoom-in-95`, …); the package isn't installed.
- Tailwind v4's `scale-*`/`rotate-*`/`translate-*` set the `scale`/`rotate`/`translate` properties, not `transform`, so list those in transitions.
- shadcn's `data-selected:` variant matches only `data-selected="true"`, which Base UI never sets. Use `data-[selected]:` (or `group-data-[selected]/…`).

### Storyboard

`/storyboard` renders every component and page story in isolation. It's always on in development; production builds include it only with `ENABLE_STORYBOARD=true` (the e2e build sets this, and `e2e/storyboard.spec.ts` fails on any console error or warning in any story).

- A story file is `src/stories/components/<slug>.stories.tsx` or `src/stories/pages/<slug>.stories.tsx`, exporting `stories: StoryFile` (`src/components/storyboard/types.ts`). Register it in `src/stories/manifest.ts` (slug, title, sidebar group) and `src/stories/registry.ts`.
- Stories are client components, so they can use hooks, but they are still server-rendered: touch browser-only APIs (`window`, `URL.createObjectURL`, `AudioContext`, …) only in effects or event handlers, or hydration fails. Server code imports only the manifest; **never import `registry.ts` or a story file from a Server Component.**
- Shared story helpers live in `src/stories/` (e.g. `sample-voice.ts`, a generated voice clip and fake microphone stream for the audio stories). Never import them from `src/components`.
- Layouts: `centered` (default; single components), `padded` (forms, lists, tables), `fullscreen` (whole app screens; rendered in an iframe with mobile/tablet/desktop widths so breakpoints behave).
- `/storyboard/view/<slug>?story=<story-slug>` shows one story with no chrome, for screenshots.
- When you add or change a component, update its stories and check them in the storyboard in light and dark mode.
