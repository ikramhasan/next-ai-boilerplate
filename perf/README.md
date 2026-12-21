# Performance harness

Measures the chat UI on a production build in headless Chromium, the same
way every time, so a change can be judged by numbers instead of by feel.

```bash
pnpm perf -- --label <name>            # everything: ~17 min, plus 2-4 min to build
pnpm perf -- --label x --quick         # fewer repetitions, for iterating (~6 min)
pnpm perf -- --label x --only switch,typing --no-build
pnpm perf -- --label x --cpu 1         # skip the 4x runs
pnpm perf -- --label x --only hard-load --reps 3   # triple the repetitions
pnpm perf:compare baseline <name>      # headline medians side by side
pnpm perf:compare baseline <name> --all
pnpm perf -- --label <name>-profile --only profile # CPU profiles (see below)
pnpm perf -- --render <label>          # rewrite <label>.md from its .json
pnpm perf -- --analyze <label>         # redo a profile summary from saved profiles
```

Needs the compose services (`pnpm services:up`) and `.env.local` like the e2e
suite. Each run builds (`pnpm build`) unless `--no-build`, starts the server
on `PERF_PORT` (default 3941; never reuses a running server), seeds a fresh
user, runs the scenarios with one worker and no retries, stops the server,
and writes:

- `perf/results/<label>.json`: every raw sample (and per-sample extras such
  as frame intervals), the commit, whether `src/` had uncommitted changes,
  the machine and its load average at the start.
- `perf/results/<label>.md`: the headline table, then every metric per
  scenario (n, median, p90, min, max).

`perf/.tmp/` (seed file, per-scenario results, Playwright output) is scratch
and ignored by git. The harness deletes nothing it did not create: its own
users and chats stay in the database like the e2e suite's (each run makes new
ones), and its three scratch chats for the tool templates are deleted.

It is not part of `pnpm test:e2e` (that config's `testDir` is `e2e/`), and
`pnpm check` covers it (biome, typecheck, knip).

## Data

`perf/lib/seed.mts`, deterministic text from `perf/lib/content.mts`:

- One user (`e2e-perf-…`) with threads of 2 (the "pivot" every switch starts
  from), 4, 30, 200 and 1000 messages, a second 200-message thread for
  streaming (it grows), and six 30-message threads. User and assistant
  alternate on one branch, `selected_leaf_id` set, marked read.
- Assistant answers are 600-2500 characters (8% are 4000-7000): prose,
  `##`/`###` headings, nested lists, a table, fenced code in ts, python,
  bash, sql and json (3-45 lines), inline code, KaTeX (`$$…$$`), blockquotes.
- Reasoning, tool calls and sources are not hand-written. At seed time three
  turns go through the mock model (a plain answer, `mock:tool`,
  `mock:search`); seeded answers reuse those stored parts with their own
  text: 10% have a web search with sources, 15% a tool call, about 40% a
  reasoning part, the rest text only. Tool call ids are made unique per
  message. Every answer carries the mock's metadata (credits, status).
- A second user with 3,000 chats (titles only, spread over Today …
  Older; five of them with 30 messages).
- Each user is granted 100,000 credits (an `admin` grant row noted "perf
  harness"), and the turn rate limit is cleared for the harness's own user
  before each turn it sends.

## Scenarios and metrics

Chats left behind may stay mounted but hidden (`display: none`, the chat
area's kept screens): every check reads what is on screen (the visible
message scroller, visible answers, the visible composer:
`checkVisibility()`), never the first match in the document. This changes
no measurement of a page with one screen; with several it measures the one
on view, as before.

Unless stated, times are measured inside the page with `performance.now()`
from the click (or the navigation's start), checked on every animation frame.
"Complete" includes the two frames after the condition holds (about 33 ms at
60 Hz): a lower bound for any switch is ~35 ms. Each metric is reported at
CPU throttling 1x and 4x (`Emulation.setCPUThrottlingRate`; 4x approximates a
mid-range phone) unless noted.

1. **switch** (in memory): the chat was opened earlier in the session;
   every switch starts from the 2-message pivot (so leaving a big chat is
   never in the number). Per size: `first paint` (the frame after any of the
   target's messages is in the DOM), `complete` (two frames after the last
   message's text is visible in the viewport and the list is scrolled to the
   end), `settled` (the last DOM change or layout shift before 150 ms of
   quiet, cap 4 s; the scroller's own `data-autoscrolling`/`data-scrollable`
   flips are ignored; in the baseline it always equals `complete`: nothing
   changes after the content first shows, highlighting included), long tasks (`longtask` entries: sum, longest,
   blocking time over 50 ms), and the renderer's busy time from CDP
   `Performance.getMetrics` deltas (script, layout, style recalc). Note that
   React renders in 5 ms slices, so long tasks badly under-count the work:
   read `script (CDP)` for how much the main thread did. Since the chat area
   keeps the last four screens mounted (`kept-screens.ts`), every measured
   switch here is a return to a kept screen (a visibility flip); in the runs
   before kept screens (`baseline`, `baseline-2`) a switch mounted the chat,
   and so did a 1000-message one until the message window (it was too heavy
   to keep): compare those with **first-open**.
   1b. **first-open** (in memory, not kept): the chat's content is in memory
   but its screen was dropped (six other chats and the pivot are opened
   first; the run fails if any of its messages is still in the document), so
   the switch mounts the conversation: the cost every chat pays the first
   time it is opened in a tab. 30, 200 and 1000 messages; the same metrics
   as **switch**. Added with the message window; `w0-first-open` is the code
   before it, measured with this scenario.
2. **switch-after-reload**: the page is reloaded on the pivot, then the
   first switch to a chat stored on the device by an earlier visit (read from
   IndexedDB), 30 and 200 messages.
3. **hard-load**: warm (a returning visit: same profile, HTTP cache and
   IndexedDB filled, `page.reload()`) and cold (a fresh browser context each
   time) loads of `/chat/<id>` at 0 and 100 ms of added latency per request
   (CDP network emulation). `conversation visible` (the list's last item
   holds the seeded end marker, is visible, scrolled to the end; from
   navigation start), `chat list visible`, `interactive` (the first real
   keystroke after which the send button turns on within two frames, i.e.
   React handled it; tried in a loop from the moment the field exists, so
   its resolution is one round trip, ~10-30 ms), `blocking time` (sum over
   50 ms of long tasks up to interactive), and the scripts fetched (count,
   bytes on the wire, decoded bytes, from CDP `Network`). To fit the time
   budget, 4x runs only at 0 ms and only the 30- and 200-message threads.
4. **streaming**: `mock:long` and `mock:markdown` sent from the composer in
   the 200-message thread and in a new chat. Frame intervals from a rAF loop
   while text streams (median, p95, p99, max, frames over 50 ms), long
   tasks, script time from send to the end, the stream's duration (the
   mock's pacing: 25 ms per three words), and how the view moved: `view jumps
   up` (frames where `scrollTop` went back up by more than 1 px), `largest
   scroll move`, `end from bottom` (distance from the bottom when the answer
   ended).
5. **scrolling**: the 200 and 1000 threads, real wheel input
   (`page.mouse.wheel`, 120 px steps with a 16 ms pause, 10,000 px up, then
   back down, from a fresh load each round; the achieved speed is reported,
   about 2,400 px/s because each step is also a CDP round trip). Since the
   message window (`message-window.ts`) a thread opens with its last turns
   mounted, so this scenario measures mounting earlier turns as the view goes
   up (one per frame, kept in place by the scroller), which is the work a
   reader's scroll now causes: both threads mount the same ~10,000 px. Frame intervals, long tasks, script and
   layout+style time, layout shifts (count and score, Layout Instability
   API) and `items painted late`: message items that stopped being skipped by
   `content-visibility` while already inside the viewport
   (`contentvisibilityautostatechange`), i.e. could have shown blank for a
   frame.
6. **typing**: 80 characters with real key events 80 ms apart in the
   composer with the 200 and 1000 threads open, and in the 200 thread while
   `mock:long` streams (keys typed until it ends). Per keystroke:
   `key→frame` (from the keydown's timestamp to a task queued in the next
   animation frame, which runs once that frame is produced; every
   keystroke), and the Event Timing API (`event` entries of an interaction:
   longest duration, processing time). Chrome reports only entries of 16 ms
   or more, so `keys with event ≥16ms` is the share of keystrokes that had
   one and the duration percentiles are over those only. Plus frames, long
   tasks and script time.
7. **sidebar** (3,000 chats): `warm reload: list visible` (from navigation
   start to the first chat link visible), wheel scrolling through the list
   (120 steps of 300 px; rows before and after: more load as the end comes
   into view), `open row menu` (click on a row's options button to the menu
   visible, plus two frames; its opening animation still runs) and `pin`
   (click on Pin to the row shown under "Pinned").
8. **new-chat**: from the open 200 (1x and 4x) and 1000 (1x) threads, click
   "New chat" to the welcome and an empty, visible composer (plus two
   frames). `first message: first text on screen` (1x): send to the first
   answer text; the mock's own delays dominate it, not the app.
9. **memory** (1x): JS heap after a forced GC (`HeapProfiler.collectGarbage`,
   twice) and DOM node count (CDP `Nodes`, which counts nodes not yet
   collected too, and elements in the document) on the pivot, with the 1000
   thread open, and after switching through ten more chats; elements per
   message in the 200 thread (over the messages mounted: since the message
   window, its last turns).
10. **bundle**: scripts fetched by a cold load of `/`, `/chat/<id>` and
    `/settings` (until load plus 2 s of quiet), and the chat page's largest
    chunks with what is in them: per package from source maps when the build
    has them, otherwise by fingerprints (strings a library is known to
    contain, which can over-report: a chunk that merely names "katex" counts).

## Noise and what to trust

`perf/results/noise.json` holds each metric's relative difference between two
full runs of the unchanged code (`baseline` and `baseline-2`, made with
`pnpm perf:compare baseline baseline-2 --write-noise`). The `.md` tables show
it per metric ("Noise", bold when over 5%), and `perf:compare` marks a change
smaller than it (or 5%, whichever is larger) with `~`: do not believe it.
Re-measure the noise after changing a scenario's repetitions or steps.

Between the two baseline runs, 303 of 371 non-count metrics moved less than
5%. Every switch, switch-after-reload, cold-load, streaming script-time,
scrolling and memory headline is within 5% (most within 2%). Too noisy to
judge a small change by:

- warm hard loads at 1x (`conversation visible` 6-22%: the replica's local
  read and the server's answer race; `chat list visible` up to 220%), and
  the sidebar's `warm reload: list visible` (25-27%). Use `--only hard-load
  --reps 3` or compare `interactive`, which is steadier.
- typing while an answer streams at 4x (19%), streaming frame percentiles at
  4x (7%), new chat at 4x (9%), and the 4x `first paint` of a 4-message
  switch (12%).

Rules of thumb:

- Busy-time metrics (`script (CDP)`) and the switch/load times are the
  stable ones; use them to judge render work.
- Frame-interval percentiles quantise to 16.7 ms steps, and `frames over 50
  ms` and `long tasks` are counts of rare events: they move between runs by
  more than 5% and are for spotting a regression, not for measuring a small
  gain.
- Anything at 100 ms latency depends on how requests line up on six HTTP/1.1
  connections.

## Caveats

- **HTTP/1.1 on localhost.** The server is the standalone Next.js server
  without TLS or HTTP/2; every request on localhost is fast, and the six
  connection limit shapes the cold loads with added latency. Real
  deployments differ (CDN, HTTP/2/3, compression settings).
- **The mock model** paces answers itself (25 ms per three words for
  `mock:long`/`mock:markdown`), with reasoning first. Streaming metrics show
  the app's cost of rendering that stream, not a provider's.
- **Headless Chromium** with a fixed 1280×800 viewport, GPU rasterisation
  may be software. Paint and composite cost differ from a real browser.
- **CPU throttling is a simulation**: it slows the renderer's main thread
  only, not the GPU, the network or the server.
- **Answers sent in a seeded thread jumped the view to the top** in runs
  before the fix (`baseline`, `baseline-2`: `view jumps up` 2, `end from
  bottom` ~44,000 px): the streaming answer was off screen while the
  200-message thread was measured, so those runs' streaming numbers in that
  thread are for an answer nobody could see. Fixed in the app (questions a
  chat opened with are no longer scroll anchors, `conversation.tsx`);
  `e2e/chat-scroll.spec.ts` covers it.
- **The machine is shared.** Other processes (other worktrees' servers, an
  emulator) add noise; the run records the load average at its start.
- The harness's own observers run in the page (a rAF loop during frame
  measurements, a MutationObserver for 150 ms after a switch): small, the
  same in every run.

## Profiling build

`--only profile` writes CPU profiles (`perf/results/profiles/<label>/*.cpuprofile`,
open them in Chrome DevTools' Performance panel; ignored by git) and
`summary.md`/`summary.json` (self time by category and the top functions,
averaged per profile, an "inclusive" table (time with a given library
anywhere on the stack, callees included), plus CDP busy times): switching
into the 200 thread (1x, 4x) and the 30 thread, one second of streaming into
the 200 thread, typing 20 characters with it open, a warm hard load of it,
wheel-scrolling 5,000 px up the 1000 thread, and wheel-scrolling the 3,000-chat
user's sidebar as the sidebar scenario does. The categories are rules on
the mapped module path (`perf/lib/profile.mts`). Our own `src/` files pass
through the React Compiler before Turbopack, so their mapped line numbers
can be off; the package frames are exact. `pnpm perf -- --analyze <label>`
redoes the summary from the saved profiles and `manifest.json` after a
change to the rules (the build's maps must still be on disk).

Minified chunks only map back to modules with source maps. For a profiling
build, temporarily add `productionBrowserSourceMaps: true` to `nextConfig` in
`next.config.ts`, run `pnpm perf -- --label <name>-profile --only profile`
(it builds), then revert the line and rebuild before measuring anything else
(maps do not change the code that runs, but keep the measured build plain).
