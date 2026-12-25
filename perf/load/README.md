# Load test: how many answers one server streams at once

```bash
pnpm perf:load                                        # 1, 10, 20 and 30 people
pnpm perf:load -- --label big --levels 1,40,60 --worker-concurrency 60
pnpm perf:load -- --no-build --levels 1,25            # the build that is there
pnpm perf:load -- --render <label>                    # the .md again
```

Needs the compose services, `.env.local` and a migrated database
(`pnpm db:migrate`). It builds, starts one production server on
`PERF_LOAD_PORT` (default 3943) with the mock model and mock providers, and
raises the number of people asking at once, one level after another. A level
takes about a minute; it stops after two levels in a row broke (`--all` goes
on). Results go to `perf/results/<label>.json` and `.md`
(only the `.md` of the runs in docs/deployment.md, section 9, are in git); every option is at
the top of `run.mts`. It is not part of CI: the numbers mean nothing on a
shared runner.

## What a simulated person does

A signed-in account of its own (the app's limits per user stay on), an open
tab that holds the local replica's event stream and pulls when told to, and
two answers in a row in new chats. People start spread over one answer's
length, so they are at different points of it. The text each one receives is
compared with the script: a wrong, cut or refused answer is a failure.

## The pace of the mock

`mock:realistic` (`src/lib/ai/mock/scenarios.ts`): 1.5 s until the first
word, two seconds of reasoning, then about 1,000 tokens of text at 16 chunks
and 68 tokens a second, 19 seconds in all. It keeps to the clock however
slowly it is read, as a provider does. This pace is an assumption, not a
measurement of real Claude. A model that sends more chunks a second costs the
server more per answer.

## Reading the table

- **First text** is the first word of the answer, the mock's own 3.4 s
  included: compare it with the row for one person.
- **Gap** is the time between two arrivals of new words; the mock's is 63 ms.
- **Health check** needs neither a session nor the database, so what it takes
  beyond a few milliseconds is the time the server's one JavaScript thread
  was busy with other things.
- **Jobs running / waiting**: turns and steps that hold a worker, and those
  waiting for a free one (`WORKFLOW_POSTGRES_WORKER_CONCURRENCY`).
- **CPU** and the health check are from the middle of the level, while everybody
  was streaming; memory, connections and jobs are the highest seen. The app can
  use a little over one core: JavaScript has one, and encryption, compression
  and garbage collection run beside it.
- **Verdict**: a level holds when nothing failed, 95% of answers began at
  most a second later than for one person alone, and at most 5% had a pause
  of over a second (`LIMITS` in `report.mts`).
- **Other CPU** is what everything else on the machine used. Over 1.5 cores
  the row says "busy": run it again.

## What it refuses

- A target that is not this machine, unless `--allow-host` names it exactly.
  It floods what it is pointed at. Such a server must run `AI_MOCK=true` with
  Turnstile's test keys, and its database and Mailpit must be the ones
  `.env.local` and `e2e/chat-helpers.mts` name: the accounts are made there.
- To go on when the first answer is not the mock's text. With a real model
  behind the target, that one answer is all it costs.
- A database or mail server that is not on this machine, a port something else
  is running on, and a pool that would take the last
  connections of a Postgres others use too.
