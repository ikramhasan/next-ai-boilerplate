# Deploying

One Docker container on your own server behind Cloudflare, with Postgres
beside it, Cloudflare R2 for files and Resend (SMTP) for email. Follow it top
to bottom. `deploy/docker-compose.production.yml` puts it together; the
sections below explain each piece.

## 1. What runs

| Piece                 | Where                          | Notes                                                                                                                                                                   |
| --------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App                   | `Dockerfile`, default target   | Next.js standalone server, Node 24, user `node`, port 3000. Runs the durable workflow worker and the hourly scheduler in-process, behind the request guard (section 4). |
| Migrations            | `Dockerfile`, target `migrate` | One-shot: app migrations (`drizzle/`) then the Workflow SDK's tables. Exits 0.                                                                                          |
| Postgres 18           | compose service                | App tables in `public`; workflow tables in `workflow` and `graphile_worker`.                                                                                            |
| Document converter    | compose service                | Gotenberg 9.13.1 (LibreOffice behind HTTP). Converts Word and PowerPoint uploads to PDF and counts the pages of every PDF upload. Reachable by the app only (below).    |
| Cloudflare Tunnel     | compose service                | The only way in. No inbound port is open on the server.                                                                                                                 |
| R2, Resend, Anthropic | external                       | Reached over HTTPS / SMTPS from the app.                                                                                                                                |

**The document converter.** Chat attachments in Word and PowerPoint are
converted to PDF when they are uploaded, and every uploaded PDF is sent to
the converter for its page count (docs/architecture.md, "Attachments"). It
parses files from strangers with LibreOffice, so it is treated as hostile:

- **Isolated.** It has its own network, `converter`, which is `internal:
  true` and has only `app` and `converter` on it: no route to the internet,
  none to Postgres, no published port. It gets no secrets, no environment,
  no volumes, a read-only filesystem with tmpfs scratch space, no
  capabilities and `no-new-privileges`. Its flags turn off downloads from
  URLs and webhooks, and forbid LibreOffice from reaching any address,
  private or public, that a document links to. The app sends it a
  fixed file name, never the user's, and only files it identified from their
  bytes: the converter itself validates nothing.
- **Memory: 2 GB** (`mem_limit`). LibreOffice's memory grows about 110 MB
  per MB of document markup, so the app refuses Word and PowerPoint files
  with more than 8 MiB of markup, or whose ZIP entries hold more than they
  declare, before sending them (`MAX_CONVERSION_MARKUP_BYTES`,
  `checkConvertible`). Lowering the memory means lowering that limit too. Its 60-second
  `--api-timeout` ends a conversion that runs away; the app waits at most 70
  seconds (`CONVERSION_TIMEOUT_MS`) and sends two files at a time per
  instance (`MAX_CONCURRENT_CONVERSIONS`).
- **When it is down** (or still starting: the app waits for its health
  check), uploads of Word, PowerPoint and PDF files are refused with "Files
  can't be opened right now" (503). Images, Excel and text uploads, and
  every attachment already stored, keep working. `/api/health/ready` does
  not check it.
- **Upgrading its image.** Change the tag in both
  `deploy/docker-compose.production.yml` and `docker-compose.yml`, then run
  `pnpm services:up`, `pnpm test:integration` and `pnpm test:e2e` against
  it before deploying. An unknown form field or flag is an error (a field
  documented for 9.14 did not exist in 9.13.1), and the app's error mapping
  (`converter.ts`) depends on its status codes and messages. Conversions are
  not reproducible between versions, which is fine: what was converted is
  stored and never converted again.

## 2. Build the images

Two values are baked into the browser bundle, so they are build arguments.
Nothing secret is needed to build, and no secret or `.env` file ends up in an
image (`.dockerignore` keeps them out of the build context).

```bash
docker build -t myapp:2026-12-14 \
  --build-arg NEXT_PUBLIC_APP_URL=https://app.example.com \
  --build-arg NEXT_PUBLIC_TURNSTILE_SITE_KEY=0x4AAAA... .
docker build --target migrate -t myapp-migrate:2026-12-14 \
  --build-arg NEXT_PUBLIC_APP_URL=https://app.example.com \
  --build-arg NEXT_PUBLIC_TURNSTILE_SITE_KEY=0x4AAAA... .
```

Sizes as built here: app 379 MB, migrate 256 MB (both mostly the shared
`node:24-alpine` base; the migration bundle itself is 11 MB). With the
compose file, `docker compose ... up -d --build` builds both from
`production.env`.

A new public URL or Turnstile site key means a new image. Everything else is
read when the container starts.

## 3. Environment

Copy `deploy/production.env.example` to `deploy/production.env` (gitignored)
and fill it in. `src/env.ts` validates it at startup; a container with an
invalid or missing value logs the problem and exits 1 instead of serving.
Generate every secret separately.

| Variable                                                               | Value                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_APP_URL`                                                  | `https://app.example.com` (build argument too)                                                                                                                                                                                                                                                                                            |
| `BETTER_AUTH_URL`                                                      | The same origin. Must be https in production.                                                                                                                                                                                                                                                                                             |
| `BETTER_AUTH_SECRET`                                                   | `openssl rand -base64 32`                                                                                                                                                                                                                                                                                                                 |
| `TOOL_APPROVAL_SECRET`                                                 | `openssl rand -base64 32`                                                                                                                                                                                                                                                                                                                 |
| `DATABASE_URL`, `WORKFLOW_POSTGRES_URL`                                | `postgres://app:<password>@postgres:5432/app` (both the same database)                                                                                                                                                                                                                                                                    |
| `POSTGRES_PASSWORD`                                                    | `openssl rand -hex 24` (hex needs no URL escaping)                                                                                                                                                                                                                                                                                        |
| `TRUST_CLOUDFLARE_PROXY`                                               | `true` behind Cloudflare, `false` otherwise. Required: the server refuses to start without it (section 4)                                                                                                                                                                                                                                 |
| `TURNSTILE_SECRET_KEY`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`               | From your Turnstile widget (section 4)                                                                                                                                                                                                                                                                                                    |
| `S3_*`                                                                 | R2 (section 5)                                                                                                                                                                                                                                                                                                                            |
| `DOCUMENT_CONVERTER_URL`                                               | `http://converter:3000` (the compose service; section 1)                                                                                                                                                                                                                                                                                  |
| `SMTP_*`, `EMAIL_FROM`                                                 | Resend (section 6)                                                                                                                                                                                                                                                                                                                        |
| `ANTHROPIC_API_KEY`                                                    | From console.anthropic.com. `AI_MOCK=false`.                                                                                                                                                                                                                                                                                              |
| `TINYFISH_API_KEY`                                                     | From agent.tinyfish.ai/api-keys: the chat's web search and page reading                                                                                                                                                                                                                                                                   |
| `APP_ANTHROPIC_BASE_URL`                                               | Optional, e.g. a Cloudflare AI Gateway URL ending in `/v1`                                                                                                                                                                                                                                                                                |
| `SONIOX_API_KEY`                                                       | Optional: voice dictation, and audio and video attachments (section 14). Without it (and without `AI_MOCK`) neither is offered.                                                                                                                                                                                                           |
| `SONIOX_REGION`                                                        | `us` (default), `eu`, `jp` or `in`: the region of the Soniox project the key belongs to (section 14)                                                                                                                                                                                                                                      |
| `WORKFLOW_TARGET_WORLD`                                                | `@workflow/world-postgres`                                                                                                                                                                                                                                                                                                                |
| `WORKFLOW_POSTGRES_ENCRYPTION_KEYS`                                    | `[{"id":"k1","from":"<deploy time, UTC>","key":"<openssl rand -base64 32>"}]`. Required in production. Rotate by adding an entry with a later `from`; keep old entries while their runs may still be read (until metadata retention removed them). Losing a key makes its runs unreadable, not the chats: those live in the app's tables. |
| `WORKFLOW_POSTGRES_JOB_PREFIX`                                         | e.g. `prod_` (section 9)                                                                                                                                                                                                                                                                                                                  |
| `WORKFLOW_POSTGRES_WORKER_CONCURRENCY`, `..._MAX_POOL_SIZE`            | `40` and `42` (section 9)                                                                                                                                                                                                                                                                                                                 |
| `WORKFLOW_POSTGRES_JOB_LOCK_STALE_SECONDS`                             | `30`                                                                                                                                                                                                                                                                                                                                      |
| `WORKFLOW_POSTGRES_APPLICATION_MANAGED_SHUTDOWN`                       | `1`                                                                                                                                                                                                                                                                                                                                       |
| `WORKFLOW_POSTGRES_DATA_RETENTION_DAYS`, `..._METADATA_RETENTION_DAYS` | `30` and `60` (section 8)                                                                                                                                                                                                                                                                                                                 |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`                             | Optional (section 10)                                                                                                                                                                                                                                                                                                                     |
| `COMPOSIO_API_KEY`                                                     | Optional (section 15). Leave `COMPOSIO_MOCK` unset.                                                                                                                                                                                                                                                                                       |
| `CREEM_API_KEY`, `CREEM_WEBHOOK_SECRET`                                | Optional, together (section 16): paid plans. The live store's key and its endpoint's signing secret. Leave `CREEM_MOCK` unset.                                                                                                                                                                                                            |
| `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_POSTHOG_HOST`                  | Optional, together (section 17): analytics. Build arguments too.                                                                                                                                                                                                                                                                          |
| `POSTHOG_PERSONAL_API_KEY`, `POSTHOG_PROJECT_ID`                       | Required with the two above                                                                                                                                                                                                                                                                                                               |
| `CLOUDFLARE_TUNNEL_TOKEN`                                              | Compose only, for `cloudflared`                                                                                                                                                                                                                                                                                                           |

The image sets `NODE_ENV=production`, `PORT=3000`, `HOSTNAME=0.0.0.0` and
`NEXT_MANUAL_SIG_HANDLE=true`; leave them. `HOSTNAME` matters: Docker sets it
to the container id, which would bind the server to the container's address
only and break the workflow worker, which delivers to `http://localhost:3000`.
Do not set `WORKFLOW_LOCAL_BASE_URL`: the server sets it itself, with the
credential the request guard checks (section 4), and overwrites any value.

The image starts the server as `node --import=./request-guard/preload.ts
server.js`. If you run the standalone output another way (a different base
image, a process manager), keep that `--import`: without it the server logs
`[startup] the request guard is not loaded` and exits instead of serving.

`docker run --env-file` does not strip quotes; Compose's `env_file` does. Write
values without quotes if you use `docker run`.

## 4. Cloudflare

**Tunnel.** Zero Trust > Networks > Tunnels > Create (cloudflared). Copy the
token into `CLOUDFLARE_TUNNEL_TOKEN`. Add a public hostname
(`app.example.com`) whose service is `http://app:3000`. Proxied orange-cloud
DNS without a tunnel works too, but then firewall the server so only
[Cloudflare's IP ranges](https://www.cloudflare.com/ips/) reach it.

**The workflow routes.** The Workflow SDK serves internal routes under
`/.well-known/workflow/` (generated by `withWorkflow`); the in-process queue
worker delivers every step of every chat turn to them. The SDK's Postgres
World does not authenticate those deliveries, so the app does, in the
request guard (`src/request-guard/`), which Node loads before the server and
which sees every request before Next.js does:

- A request for those routes is let through only when its TCP peer is a
  loopback address **and** it carries a random credential made when the
  process started, which only the worker sends. Anything else, from the
  internet, the LAN, a Docker network, a reverse proxy or this host, is
  answered with a 404 before the route runs or its body is read. Nothing
  needs configuring, in development, `pnpm start` or the image, and the
  server refuses to start if the guard is missing.
- As a second lock, `next.config.ts` rewrites a request for that prefix that
  carries Cloudflare's `CF-Connecting-IP` or `CF-Ray` header to the same 404.
- Even a delivery that got through could not spend money or touch another
  user's data: a turn calls the model, runs a tool or saves a message only
  for the `run` row `POST /api/chat` recorded after its session, rate,
  spend and concurrency checks, and only for that row's user, chat and
  message.

Recommended as defence in depth, not required: a Cloudflare block rule, so
such requests never reach the server. Security > WAF > Custom rules > Create:

- Expression: `(starts_with(http.request.uri.path, "/.well-known/workflow/"))`
- Action: Block

The app does not use `createWebhook()`, so nothing under that prefix needs
to be public. Check after deploying:
`curl -X POST https://app.example.com/.well-known/workflow/v1/flow` gets
Cloudflare's block page (or, without the rule, a 404).

**`TRUST_CLOUDFLARE_PROXY` and the client IP.** Rate limits on sign-in,
sign-up, password reset and verification emails are per client IP, on top
of per-email limits and the captcha. Where the IP comes from
(`src/lib/auth/client-ip.ts`):

- `true`: Cloudflare's `CF-Connecting-IP`, which Cloudflare overwrites on
  every request. Set it only when every request arrives through Cloudflare
  (the tunnel guarantees that); otherwise a client could send the header
  itself. A request without the header (one that did not come through
  Cloudflare) falls back to the peer address below.
- `false`: the TCP peer address, recorded by the request guard (a header a
  client sends is ignored). That is the client when the server is reached
  directly. When the peer is a private, loopback or other shared address (a
  reverse proxy, the tunnel's container, Docker's port forwarding), it may
  stand for many clients, so it is not used: those requests get no per-IP
  limit at all, never one bucket shared by everyone, and rely on the
  per-email limits and the captcha.

`X-Forwarded-For` and similar headers are never read. The variable is
required in production, so the choice is always explicit. Behind the
tunnel with `false`, every request comes from the `cloudflared` container
and loses its per-IP limit; the server then logs
`[auth] requests carry Cloudflare headers but TRUST_CLOUDFLARE_PROXY=false`
(at most every ten minutes). Behind a different reverse proxy, per-IP
limits are off until you teach `client-ip.ts` that proxy's header.

**Caching.** Cloudflare does not cache HTML by default; leave it so. A
"Cache Everything" rule would ignore `Vary` and serve one visitor's answer
to all: the landing page to signed-in users, Bengali to English readers,
Markdown to browsers.

**Turnstile.** Turnstile > Add widget, hostname `app.example.com`, mode
Managed. The site key is a build argument
(`NEXT_PUBLIC_TURNSTILE_SITE_KEY`), the secret key is `TURNSTILE_SECRET_KEY`.
With real keys the server also checks that the token was issued for your
hostname.

**Uploads.** Attachments go through the app (20 MB per file). Audio and video
may be 500 MB, but go up in requests of 8 MB (`RECORDING_PART_BYTES`), so
Cloudflare's request body limit (100 MB on the Free plan) is above everything
the app sends. A proxy of your own in front needs to let 20 MB through.

## 5. Cloudflare R2

Create a bucket (private; no public access, no custom domain: the app serves
files itself after checking ownership). R2 > Manage API tokens > Create, with
Object Read & Write on that bucket only (it covers the multipart uploads that
audio and video files use; the app aborts the ones left unfinished, and R2
drops any it missed after 7 days).

```
S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
S3_REGION=auto
S3_ACCESS_KEY_ID=<token access key id>
S3_SECRET_ACCESS_KEY=<token secret>
S3_BUCKET=<bucket>
S3_FORCE_PATH_STYLE=true
```

No CORS rule is needed: the browser never talks to R2.

**Or on the server.** Without R2 (enabling it asks for a payment method),
the compose file can run RustFS, the S3-compatible store development uses,
beside the app: set `COMPOSE_PROFILES=vm-storage`,
`S3_ENDPOINT=http://s3:9000`, `S3_REGION=us-east-1` and generate the key
pair yourself (`deploy/production.env.example`). The `s3` service is on the
internal network only (the app serves every file itself), `s3-init` creates
the bucket, and the files live in the `s3-data` volume: on this server only,
until the backups (section 19) copy them elsewhere.

## 6. Email: Resend over SMTP

Verify your sending domain in Resend (the DNS records it lists), create an API
key with sending access, then:

```
SMTP_HOST=smtp.resend.com
SMTP_PORT=465          # implicit TLS
SMTP_USER=resend
SMTP_PASSWORD=<Resend API key>
EMAIL_FROM="Your App <no-reply@example.com>"   # on the verified domain
```

## 7. Database and migrations

**Migrations run as their own step, before the app starts.** In the compose
file the `migrate` service does it on every `up`, and the app waits for it to
exit 0. By hand:

```bash
docker run --rm --network <net> \
  -e DATABASE_URL=... -e WORKFLOW_POSTGRES_URL=... myapp-migrate:2026-12-14
```

It applies the app's pending migrations in one transaction, then the Workflow
SDK's own bootstrap, all while holding one Postgres advisory lock: jobs
started together (two deploys, two hosts) run one after another, and the
later ones find nothing to do. It needs only the two database URLs. Migrations must stay backward compatible for the length of a
deploy: the old container keeps running while the new one's migrations
apply. To change the schema, see AGENTS.md ("Database changes").

The rollout that introduces credits: model calls completed by the old
containers during the deploy are recorded with `credit_micros = 0` (the old
code does not charge), so they are not charged to anyone.

**Connections.** Each app container holds up to: 10 (the app's pool) +
`WORKFLOW_POSTGRES_MAX_POOL_SIZE` (42) + 1 to 2 dedicated LISTEN connections,
and one more LISTEN for the local replica's hints (`user_sync`, opened with
the first signed-in browser), so about 55 (measured under load). The migration
job uses 2 briefly. The compose file sets `max_connections=200`: three
containers plus admin sessions. Postgres' own default of 100, which many hosted
databases keep, fits one: raise it there before setting 40 and 42 on two, or
stay at 20 and 22 (about 35 each). Raising it
restarts Postgres: the first `compose up` with the new value does, and the app
reconnects. A pooler in
transaction mode cannot carry the World's LISTEN; connect directly or through
a session-mode pool.

**Backups.** Everything that matters is in this one database (users, chats,
usage, the durable runs) and in the app's bucket (attachments, avatars).
Section 19 backs both up every day and says how to recover from them.

**The local replica** (docs/architecture.md, "Local replica"). Browsers keep
a copy of their user's chats and follow it by a version the database stamps
on every change.

- **The migration that adds it** (`0025_sync-triggers`) locks `chat`,
  `message`, `message_feedback` and `chat_share` against writes while it
  gives every existing chat its first version: one pass over `chat`. Turns
  saving at that moment wait for it. On a large database, deploy it at a
  quiet time.
- **After restoring a backup** (section 19), change `SYNC_EPOCH` (any new
  value) before starting the app: browsers hold versions from the database's future, and
  the new value makes each drop its copy and fetch again. A browser whose
  cursor is above the restored counter resets by itself; one below it
  would miss whatever the restore undid.
- **`SYNC_EPOCH`** is also the way to make every browser start again after
  a bug in what they stored. **`SYNC_PERSISTENCE=false`** tells them to
  keep nothing on the device (they delete what they have on their next
  pull) while everything else works as before.
- **The hint stream** (`/api/sync/events`) is a long response: one per
  signed-in browser, ended by the server after four to five minutes. It
  passes through Cloudflare as it is (a comment every 25 s keeps it under
  the idle timeout). A proxy of your own in front must not buffer it.
- **Long-lived tabs.** A tab can now stay useful across many deploys, so
  one on an old build is more likely to ask for chunks that no longer
  exist. `deploymentId` (section 9) makes such a tab reload on its next
  navigation; the Dockerfile does not set it yet.

## 8. Retention

- **Workflow data.** The durable runs (inputs, streamed output, tool payloads,
  encrypted) lose their payloads `WORKFLOW_POSTGRES_DATA_RETENTION_DAYS` after
  they finish and are deleted after `..._METADATA_RETENTION_DAYS`. A sweep on
  every instance enforces it every 5 minutes. Chats, messages and usage live
  in the app's tables and are not affected; deleting a chat deletes its runs
  at once.
- **Deleted chats' markers** (`sync_state` rows with `deleted`), which tell
  a user's other devices that a chat is gone, are removed after 30 days by
  the daily `sync-prune` task. A browser that was away longer fetches its
  list again.
- **Unattached uploads** are deleted after a day by the hourly scheduled task
  (`src/lib/scheduler/tasks.ts`, `scheduled_task` table shows its last run
  and error).
- **Usage rows.** `run` and `trace_event` are kept until the chat or user is
  deleted. `model_call` (usage, cost and credits charged per provider call;
  no message content) is kept indefinitely: deleting a chat sets its
  `run_id` null and deleting an account its `user_id`, so
  the admin totals and the credit ledger keep counting them.
- **Sign-up credit claims** (`signup_credit_claim`, an HMAC of each email
  that had sign-up credits, never the address) are kept forever, so a
  deleted and re-created account gets no second grant. Rotating
  `BETTER_AUTH_SECRET` forgets them.
- **Gift codes** (`gift`, `gift_code`, `gift_claim`) are kept forever, as
  hashes: neither a code nor an address can be read from them. The same
  rotation forgets who had which gift; the codes keep working.
- **Known devices** (`sign_in_device`: a hash of the browser's cookie and a
  name like "Chrome on Windows") are deleted 400 days after the last sign-in
  from that browser, by the daily `sign-in-devices-prune` task, or with the
  account. Rotating `BETTER_AUTH_SECRET` breaks the links in new sign-in
  emails already sent.
- **Admin audit rows** (`admin_event`) are kept forever; the target's email
  is copied into the row, so it outlives a deleted account.

## 9. How much one instance carries, and running more than one

**About 40 answers at the same time, with the settings here.** Measured with
`pnpm perf:load` (`perf/load/README.md`) on 2026-12-25: the production build,
Postgres and the simulated people together on one 6-core i5-8400 with 16 GB.
Every person has a tab open and gets answers of 19 seconds, the first word of
the text after 3.4. "Late" is against one person alone.

| Worker slots / pool | People at once | First word, 95th percentile | Pauses over 1 s | App CPU | Postgres CPU | App memory | Connections |
| ------------------- | -------------- | --------------------------- | --------------- | ------- | ------------ | ---------- | ----------- |
| 20 / 22             | 10             | on time                     | none            | 0.3     | 0.3          | 495 MB     | 28          |
| 20 / 22             | 20 (busy)      | 0.5 s late                  | none            | 0.6     | 0.6          | 616 MB     | 35          |
| 20 / 22             | 25             | **8.4 s late**              | none            | 0.6     | 0.6          | 687 MB     | 35          |
| 40 / 42             | 30             | on time                     | none            | 0.9     | 0.9          | 639 MB     | 55          |
| 40 / 42             | 40             | 0.5 s late                  | none            | 1.0     | 1.1          | 925 MB     | 55          |
| 40 / 42             | 50             | **8.3 s late**              | none            | 1.0     | 1.2          | 1130 MB    | 55          |
| 80 / 82             | 60             | **2.1 s late**              | none            | 1.1     | 1.3          | 1165 MB    | 95          |
| 80 / 82             | 80             | **14.7 s late**             | 32% of answers  | 1.1     | 1.0          | 1377 MB    | 95          |

No answer failed or lost a word at any level: too many people means waiting,
not errors. What gives way, in order:

1. **Worker slots** (`WORKFLOW_POSTGRES_WORKER_CONCURRENCY`). An answer holds
   one from the question to its last word. With all of them taken the next
   person waits for somebody else's answer to end, while the CPU has room.
2. **The app's one JavaScript thread**, somewhere between 40 and 60 answers.
   Every stream slows down together. 40 slots is the highest setting that
   held; with more, extra people get slower answers instead of a place in the
   queue (60 people on 80 slots waited less than 50 did on 40), until about 80
   break it for everyone. Past 40, add an instance.

- **Memory, connections and Postgres** were never the limit. Memory was still
  growing from level to level, and no level ran longer than two minutes: give
  the app container 1.5 GB at least and watch it. Count one core for the app
  and one for Postgres at 40.
- **Keep the pool at the slots plus 2**, as Graphile Worker asks. One run with
  60 slots on 22 connections froze answers for up to 6 seconds with the CPU
  idle (on a busy machine, not repeated).
- **Other work on the machine eats into it.** With 60 slots and 2.6 of the 6
  cores taken by something else, 45 people were 4.5 s late. On a small or
  shared virtual CPU expect less, and measure there.
- **The pace is the mock's**, 68 tokens a second in 16 pieces: an assumption.
  Tools, long conversations and attachments were not part of it.
- **One run a row**, of about a minute, from three commits of the branch that
  added the test (reports: `perf/results/load-*.md`). Only 20 / 22 ran twice:
  the second time, with 3 cores busy elsewhere, 25 people were 12.4 s late and
  6% of answers paused. "Busy": other work took 2 cores meanwhile.

**More than one instance.** The app is ready for it; these must hold:

- **Same settings everywhere:** `WORKFLOW_POSTGRES_JOB_LOCK_STALE_SECONDS`
  (30) and the retention days. A crashed instance's runs move to a live one
  after about 1.5 times the stale window (about 45 seconds).
- **`WORKFLOW_POSTGRES_JOB_PREFIX`:** identical on every instance of one
  deployment (any instance may run any turn), and different between
  deployments that share a database (staging and production on one server, or
  a developer's machine pointed at it), or they take each other's jobs.
- **Builds:** all instances run the same image. Build once with
  `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` set (a build argument you add to the
  Dockerfile; `openssl rand -base64 32`) so server actions encrypted by one
  instance decrypt on another, and consider `deploymentId` in
  `next.config.ts` for version-skew protection during rolling deploys (see
  `node_modules/next/dist/docs/app/guides/self-hosting.md`).
- **Already safe:** the hourly scheduler runs each task on one instance (a
  lease row), migrations lock, rate limits live in Postgres,
  sessions are in the database.
- **Load balancing:** any instance can serve any request, including a chat
  stream's reconnect. No sticky sessions.
- **Upgrades with turns in flight:** a run started by the old code continues
  on the new code. Keep workflow and step code backward compatible within a
  release, or drain (stop accepting new chats, wait for runs to finish)
  before deploying incompatible changes (docs/architecture.md).

## 10. Google sign-in (later)

1. Google Cloud console > APIs & Services > Credentials > OAuth client ID,
   type Web application. Authorized redirect URI:
   `https://app.example.com/api/auth/callback/google`.
2. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (both or neither) and
   restart. Nothing else: the sign-in page shows the Google button when both
   are set, and the auth route's allowlist opens the callback.
3. Try it with an account whose email already has a password account, and
   check the result is what you want (Better Auth's account linking settings
   in `src/lib/auth/auth.ts`). This path has not been run against Google yet.

## 11. Spend, and Anthropic's report as the source of truth

The app records every model call (`model_call`), prices it from the
models.dev catalogue, and charges it in credits: a user without credits
cannot start an answer. The app has no spend cap of its own. **Set a monthly
spend limit (and an alert below it) in the Anthropic console**: it is the only
bound on what all users and admins spend together. When it is reached, every
answer fails with "Chat isn't available right now" until you raise it.

**Anthropic's usage and cost report is the billing source of truth.** The
app's figures can be lower because:

- a call cut off by the stop button or a crash is recorded as `interrupted`:
  its input tokens are counted (Claude reports them when the response
  starts), its output tokens are not, because the provider never sent them;
  the usage page and the run inspector say how many such calls there were;
- a call to a model the price catalogue does not know is counted with no cost
  (`unpriced`);
- prices come from models.dev and can lag a price change.

To reconcile a day: in the Anthropic console, export usage for the day (UTC)
and the API key; compare with

```sql
select served_model_id, status, count(*),
       sum(input_tokens) input, sum(output_tokens) output,
       sum(cost_nano_usd) / 1e9 usd
from model_call
where created_at >= '2026-12-14' and created_at < '2026-12-15'
group by 1, 2 order by 1, 2;
```

Differences should be explained by interrupted calls' output and unpriced
calls. Rows whose `served_model_id` starts with `soniox/` are dictation
sessions (`stt-rt-v6`) and attached recordings (`stt-async-v6`), not Anthropic
calls: compare them with Soniox's usage page instead
(section 14). Individual calls match on `provider_request_id` (Anthropic's
`request-id`) and `provider_response_id` (`msg_...`).

## 12. Operating it

- **Health:** `/api/health` (liveness, no dependencies; the image's
  HEALTHCHECK) and `/api/health/ready` (checks the database; use it for deploy
  gates).
- **Stopping:** on SIGTERM the app stops the scheduler, hands running chat
  turns back to the queue (a model call in progress is cut and re-run from its
  start by the next process; up to about 5 seconds), closes its pool and exits
  0, within 20 seconds; the compose file allows 30
  (`stop_grace_period`). Open chat streams end and their browsers reconnect.
  A `[Graphile Worker] Failed task ... This operation was aborted` line at
  shutdown is that handover, not a fault.
- **Logs:** stdout/stderr (`docker compose logs app`), and PostHog when
  analytics is on (section 17). Prefixes: `[chat]`,
  `[workflow]`, `[scheduler]`, `[auth]`, `[server]`, `[db]`.

## 13. Admins

Admin access is granted only from the command line, by someone who already
has the database credentials. There is no sign-up, route or setting that
makes an account an admin. The account must exist, have a verified email and
no active ban; it gets admin power only once its owner has turned on
two-step verification (Settings > Security).

From a checkout (reads `DATABASE_URL` from the environment or `.env.local`):

```bash
pnpm admin:grant someone@example.com
pnpm admin:list
pnpm admin:revoke someone@example.com    # also signs them out everywhere
```

In production, with the `migrate` image (it carries the script and `pg`,
and needs only `DATABASE_URL`):

```bash
docker run --rm --network <net> -e DATABASE_URL=... \
  myapp-migrate:2026-12-14 node scripts/admin.mts grant someone@example.com
# or, with the compose file:
docker compose ... run --rm migrate node scripts/admin.mts list
```

Every grant and revoke is written to the `admin_event` audit log (actor
`cli`), next to every change admins make in the app (`/admin/audit`).
Admins cannot ban, limit or sign out another admin: revoke them here first.

The admin area is `/admin`. To everyone else (anonymous, normal accounts,
banned or unverified ones) every request to it gets the very response an
unknown URL gets: the app's "Page not found", status 404, same body and
headers. The proxy (`src/proxy.ts`) answers before any admin page renders;
the pages, actions and routes still check for themselves.

Opening the admin area asks for one of the admin's passkeys (with its PIN
or biometric), and asks again 15 minutes after that, on every device: the
check belongs to the session, so a stolen session cookie alone never opens
the area, for reading or for changes. An admin with no passkey sees "Add a
passkey to use admin" and adds one right there, after their password and
a two-step code; after you deploy this, existing admins do that before
they can use `/admin` again. From then on an admin's passkeys change only
from a session that just used one (Settings refuses otherwise), so a
stolen password cannot add a passkey. There is no fallback to the
password. A lost passkey (no other one left) is recovered with the CLI:
revoke the admin, have them remove the old passkey in Settings > Security,
grant them again, and they add a new one from `/admin`. Each check is in the account's
`auth_event` log (`admin_verified`, `admin_verification_failed`).

Every admin change asks for the admin's password once every 10 minutes,
including the first one after signing in: a new session, from a password,
a passkey or anything else, does not count as having confirmed it.

**Passkeys need user verification** (the authenticator's PIN or biometric,
`userVerification: "required"`): a passkey signs in on its own, so it must
prove who holds it. Phones, laptops (Touch ID, Windows Hello) and password
managers do this already. A passkey registered before this was required
whose authenticator did not verify the user (a security key without a PIN,
some software keys) is refused at sign-in; its owner signs in with their
password and adds it again from Settings > Security (setting a PIN on the
key first).

## 14. Voice dictation and recordings (Soniox)

The key turns two things on: dictation, and audio and video files as
attachments ("Recordings", at the end of this section).

Dictation is optional. Set `SONIOX_API_KEY` to a project API key from
console.soniox.com and the composer gets a microphone button; leave it unset
and there is none. The server only uses the key to mint single-use temporary
keys (60 seconds to connect, at most `DICTATION_MAX_SESSION_SECONDS`, 10
minutes, per session); the browser streams the audio to Soniox itself, so
the app's server never handles audio or transcripts, and neither are stored.

**Region.** A Soniox project, and so its key, belongs to one region (`us`,
`eu`, `jp`, `in`), and audio and transcripts are processed and kept there
only through that region's hosts. For EU data residency create the project
in Soniox's EU region and set its key with `SONIOX_REGION=eu`; a key used
with another region's hosts is refused. The region is read at runtime; the
Content-Security-Policy lists every region's real-time origin
(`wss://stt-rt.soniox.com`, `wss://stt-rt.eu.soniox.com`,
`wss://stt-rt.jp.soniox.com`, `wss://stt-rt.in.soniox.com`), because the
headers are fixed at build time. Those origins are the app's one
third-party connection, and `Permissions-Policy` allows the microphone for
the app's own origin only.

**Privacy.** Users' voice goes to Soniox: list Soniox as a sub-processor in
your privacy policy and say that dictation sends the microphone's audio to
it, in the region you chose. Nothing that identifies the user or the app is
sent with a key request (its `client_reference_id` is the session id).

**Cost.** Soniox bills real-time transcription by stream time (about $0.12
an hour at list price), including silence. Each session is charged to the
user in credits like a model call: the full 10 minutes when it starts,
settled to the measured time when it ends (docs/architecture.md,
"Dictation"). Set a usage limit in the
Soniox console too; if Soniox refuses a key (bad key, limit reached) the
log says `[dictation] Soniox refused a temporary key: <status> <body>` and
users see "Dictation isn't available right now."

**Recordings.** Unlike dictation, an attached audio or video file goes through
the app and is stored like any attachment, with its transcript. The server
streams it to Soniox's file API, and deletes the file and the transcript there
as soon as it has the result (Soniox deletes anything left after 30 days). Say
so in the privacy policy next to dictation. A key with restricted permissions
needs Write on the Files and Transcriptions of Speech-to-Text.

- **Cost**: about $0.10 an hour of audio at list price, charged in credits
  (docs/architecture.md, "Recordings").
- **Traffic and storage**: a file comes in once and goes out twice (to storage
  and to Soniox). It takes space in the bucket until its chat is deleted,
  within each user's 1 GB (`ATTACHMENT_QUOTA_BYTES`).
- **Memory**: 8 MB for each part being received; files are streamed on.
- **Soniox's limits**: 10 GB and 1,000 files stored at once, 100 jobs waiting.
  A refused file is tried three times, then the user can try again.
- **When it fails**, the log says `[transcription] Soniox answered <status> to
  ...`. Rows of `transcription` with `cleanup_due` still have something at
  Soniox; the scheduler's `transcriptions` task deletes it.

## 15. Connections (Composio)

Optional. Without `COMPOSIO_API_KEY` the connections page lists no apps and
the model has no connection tools. (Users can still add MCP servers of their
own there. `MCP_SERVERS_ENABLED=false` turns that off, and with both off the
page is gone. The app must be able to reach public https addresses for it, and
never needs `MCP_TEST_ORIGINS`, which is for tests. What users saved for their
servers is encrypted under `BETTER_AUTH_SECRET`: after a new secret they enter
their headers and sign in again.)

1. Create a project at platform.composio.dev and copy its API key into
   `COMPOSIO_API_KEY`. Use a project of its own for production: the key can
   read and delete every connected account of that project.
2. Never set `COMPOSIO_MOCK=true` in production: it replaces Composio with
   a scripted fake and serves a stand-in sign-in page.
3. Composio redirects users back to `https://<your origin>/connections/callback`
   (from `BETTER_AUTH_URL`); nothing has to be registered for it.
4. The first request after a deploy fills the catalogue (about 2,300 rows,
   a few seconds); the scheduler refreshes it daily.
5. Before a release, run `COMPOSIO_LIVE=1 pnpm test:integration
   integration/composio-live.test.ts` with the key in the environment:
   Composio does not promise its meta-tool schemas stay stable, and this
   test fails when a field the app relies on changes.

The page lists the apps a user can connect with no setup on your side.
An OAuth app Composio has no managed client for (X, Snowflake, DocuSign …)
is not listed, and an auth config you create for one in the Composio
dashboard is not picked up yet: `authKindOf`
(`src/lib/connections/toolkit-rules.ts`) reads only the catalogue. Users
sign in on Composio's hosted page, which shows Composio's name.

Composio bills app calls and the models it runs in its sandbox. The app
charges both to the user in credits (docs/architecture.md, "What connections
cost"), at the prices in `src/lib/ai/tools/tool-prices.ts` and
`connection-prices.ts`: compare them with Composio's pricing page before a
release. Its one-time fee per connected account past the first 1,000 is
yours, and so will be the sandbox's compute once Composio bills it. On the
free plan app calls stop at the monthly limit. Composio's rate limit is per
organisation (2,000 requests a minute on the free plan as of December
2026).

The Content-Security-Policy allows images from `logos.composio.dev` and
form posts to `connect.composio.dev` and `dashboard.composio.dev`, the
hosted sign-in page's two hosts.

## 16. Billing (Creem)

Optional. Without `CREEM_API_KEY` the app has no billing page and everyone
is on the Free plan. Creem is the merchant of record: it takes the payment,
adds tax at checkout, and sends receipts and failed-payment emails itself.

1. **Products.** With the live store's key in the environment, run
   `pnpm billing:provision` from a checkout: it creates the six products
   from `src/lib/billing/plans.ts` and changes nothing that exists. (To
   copy a test store's products instead, Creem's `creem catalog promote`
   does it by `external_id`.) The app refuses to sell a plan whose product
   is missing or priced differently, and says which in the log.
2. **Webhook endpoint.** Register `https://<your origin>/api/billing/webhook`
   with every event type, and put its signing secret in
   `CREEM_WEBHOOK_SECRET`:

   ```sh
   npx @creem_io/cli@0.14.0 webhooks create \
     --url https://app.example.com/api/billing/webhook --name "Production"
   ```

   The answer holds the secret (`webhooks secret <id>` shows it again).
   Test and live stores have separate keys, endpoints and secrets. The
   server refuses to start with a key and no secret.
3. **Cloudflare.** Creem's deliveries are server-to-server requests from
   no fixed address: give `/api/billing/webhook` a WAF skip rule if bot
   protection challenges it (Bot Fight Mode cannot be skipped by a rule;
   use Super Bot Fight Mode or turn it off). The route needs no other
   exception: it takes nothing that is not signed with the secret.
4. Never set `CREEM_MOCK=true` in production: it replaces Creem with a
   scripted fake and serves a stand-in checkout page.
5. **Keys.** The app's key needs to read products, create checkouts, read
   and change subscriptions, make customer portal links and refund a
   payment (only ever a second subscription bought by accident). Use a key
   of its own for the app, and another for `pnpm billing:provision`.
6. **Before a release**, with a test key: `CREEM_LIVE=1 pnpm
   test:integration integration/creem-live.test.ts`. Creem's response
   shapes were recorded, not promised; this fails when one the app reads
   changes.

**Watching it.** `pnpm billing:drift` (the key and `DATABASE_URL` in the
environment) compares every subscription at Creem with the database and
checks the credit ledger; it prints each difference and exits 1 when there
is one. Run it after the first real payments and renewals, and whenever a
customer's plan looks wrong. The log lines to alert on start with
`[billing]`: `gave up on event` (a webhook that failed eight times; the
daily sweep still corrects the subscription), `the provider no longer
knows` (a subscription we hold that Creem does not), `paid for a second
subscription` (refunded and ended automatically), `bought outside the app`
(someone paid through the product's own link at Creem, so no account got
the plan: refund it), and `does not match the plan` (a product changed in
Creem's dashboard).

**Local development.** `pnpm billing:listen <port>` forwards the test
store's webhooks to a local server through Creem's CLI (no tunnel); it
prints the signing secret for `.env.local`. Without a key,
`CREEM_MOCK=true` runs everything against the in-process fake.

**What the app decides, and where to change it.** Upgrades are charged
now and prorated; lower plans and cancellations take effect when the paid
period ends; unused credits do not carry over; a full refund of the
current period takes back its unused credits (docs/architecture.md,
"Billing"). Refunds themselves are yours to make, in Creem's dashboard.

## 17. Analytics (PostHog)

Optional. Without `NEXT_PUBLIC_POSTHOG_KEY` nothing is loaded, stored or
sent. docs/architecture.md, "Analytics", says what is sent and what never is.

1. **Choose the region first.** PostHog keeps a project in the EU or the US
   and does not move it. `NEXT_PUBLIC_POSTHOG_HOST` is
   `https://eu.i.posthog.com` or `https://us.i.posthog.com`.
2. **Project.** Create one and put its project key in
   `NEXT_PUBLIC_POSTHOG_KEY`. Both values are build arguments (they are in
   the browser bundle and the CSP): changing them needs a new image.
3. **Deletion.** `POSTHOG_PERSONAL_API_KEY` (a personal API key for this
   project with `person:write`) and `POSTHOG_PROJECT_ID`. The server refuses
   to start in production with a project key and without these: a deleted
   account must be deletable there.
4. **Source maps** (recommended). Another personal API key, with
   `error_tracking:write`, as the build secret `posthog_sourcemaps_key`, and
   the build arguments `POSTHOG_PROJECT_ID` and `APP_RELEASE` (the commit).
   The build uploads the maps and removes them from the image; a failed
   upload fails the build. In GitHub: the variables
   `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_POSTHOG_HOST`,
   `POSTHOG_PROJECT_ID` and the secret `POSTHOG_SOURCEMAPS_KEY`. By hand:
   `docker build --secret id=posthog_sourcemaps_key,src=<file> ...`.
5. **In PostHog's settings:** turn on session recordings
   (they show users' conversations: say so in the privacy policy, and give
   few people access to the project); set a billing limit
   for every product; add error alerts (new, reopened, spiking); and under
   Revenue add the events `plan_month_paid`, `plan_month_upgraded`, `plan_month_shortened`,
   `credit_pack_purchased` and `credit_pack_refunded`, with `revenue` in
   cents, `currency`, `product` and, for the first, `subscription_id`.
6. **Ad blockers** stop part of the browser's events. PostHog's managed
   reverse proxy avoids it: a neutral subdomain of yours (DNS only, not
   proxied by Cloudflare), named in `NEXT_PUBLIC_POSTHOG_HOST`, with
   `POSTHOG_APP_HOST` set to `https://eu.posthog.com` or
   `https://us.posthog.com` (a build argument, or GitHub variable, too when
   source maps are uploaded).
7. **An uptime check from outside** on `/api/health/ready`: a server that is
   down cannot report itself.

**Privacy.** List PostHog in your privacy policy. There is no consent prompt
yet: where the law asks for one, add it before turning this on for visitors
(`startAnalytics` in `src/lib/analytics/browser.ts`).

## 18. Continuous deployment from GitHub (optional)

`.github/workflows/deploy.yml` deploys every push to `main` to one VM, once
CI has passed on it (CI calls the deploy as its last job). The
images are built on GitHub's runners, never on the server (a Next.js build
needs several GB of memory and every core for minutes): the workflow packs
both images into one zstd archive and streams it to the VM over Tailscale,
and the VM only loads them, migrates and restarts (`deploy/vm/deploy.sh`).
There is no registry, so nothing counts against GitHub Packages' quota.

**On the VM, once** (Docker and Compose installed, the VM on your tailnet):

```bash
sudo useradd --create-home --groups docker deploy        # if it does not exist
sudo install -o root -g root -m 0755 deploy/vm/deploy.sh /usr/local/bin/next-ai-boilerplate-deploy
sudo install -d -o deploy -g deploy -m 0750 /srv/next-ai-boilerplate
sudo install -o root -g deploy -m 0640 production.env /srv/next-ai-boilerplate/production.env
```

`production.env` is section 3's file, filled in; it lives only on the server.
Then generate a key pair for the workflow and give the deploy user its public
half, restricted to the script (it can run nothing else, not even a shell):

```
restrict,command="/usr/local/bin/next-ai-boilerplate-deploy" ssh-ed25519 AAAA... next-ai-boilerplate-deploy (GitHub Actions)
```

**On GitHub** (Settings > Secrets and variables > Actions):

| Name                                                    | Kind     | Value                                                                                                                                |
| ------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `DEPLOY_SSH_KEY`                                        | secret   | The private half of that key                                                                                                         |
| `DEPLOY_KNOWN_HOSTS`                                    | variable | The VM's host key line: `<host> ssh-ed25519 AAAA...`                                                                                 |
| `TS_CI_CLIENT_ID`, `TS_CI_AUDIENCE`                     | variable | A Tailscale federated identity (trust credential) that issues `tag:ci` to this repository's workflows; no Tailscale secret is stored |
| `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | variable | The build arguments (section 2)                                                                                                      |
| `DEPLOY_HOST`                                           | variable | The VM's tailnet name. Set it last: the workflow does nothing until it is set                                                        |

The tailnet policy must let `tag:ci` reach the VM's port 22.

**What a deploy does.** It checks the commit is on `main` and that its
`CI passed` check succeeded, builds both images
for `linux/amd64` (layers cached in GitHub Actions' cache), then over SSH:
`load <sha>` (the archive on stdin; refused unless it holds exactly
`next-ai-boilerplate:<sha>` and `next-ai-boilerplate-migrate:<sha>`) and
`deploy <sha>` (`git archive <sha> deploy/` on stdin). The server runs the
migrations on their own first, so a failed migration leaves the running app
untouched, then `docker compose up --wait` (the Compose project is
`next-ai-boilerplate`, beside anything else on the VM), and finally the
workflow asks `/api/health/ready` through the public URL. Deploys queue, on
GitHub and on the server (a lock), never overlap.

**Rollback.** The five newest releases are kept with their images. On the
VM: `sudo -u deploy next-ai-boilerplate-deploy deploy <sha> < /dev/null`.
Or run the workflow by hand (Actions > Deploy > Run workflow) with an earlier
commit of `main` that passed CI, which rebuilds it.
A release from before "Compact now" (migration `0036_compact-now`) cannot
continue a chat compacted with it: its next message fails at Anthropic until
the newer release is back.

**Checks.** Nothing deploys that did not pass CI
(`.github/workflows/ci.yml`: every check in CONTRIBUTING.md, "What CI
checks"), so a push to `main` reaches the server after the full suite, about
twenty minutes. Standard runners are free for public repositories; on a
private one, CI and the deploy count against the account's Actions minutes.

## 19. Backups

The compose service `backup` (`scripts/backup.mts`, in the `migrate` image)
does this once a day:

1. **Backs up** the database with `pg_dump` and every new file in the app's
   bucket, encrypted, to a bucket of your choice.
2. **Proves it.** It downloads the backup, restores it into a Postgres server
   it starts for the purpose and compares the two.
3. **Removes** backups past `BACKUP_KEEP_DAYS`.
4. **Tells your monitor** that a good backup exists.

It never writes to the live database, and nothing readable is written outside
the throwaway server's own directory, which is removed afterwards.

### Turning it on

1. Create a **bucket used for nothing else**, with an access key for that
   bucket only (R2: Object Read & Write). Any S3-compatible store will do.
   Choose a provider or account that would survive losing this server and,
   ideally, losing the account the app's own files are in.
2. Generate the key, `openssl rand -base64 32`, and **save it somewhere other
   than this server** (a password manager), with a copy of `production.env`.

   > **If `BACKUP_ENCRYPTION_KEY` is lost, every backup is lost.** Nobody can
   > open them without it: not you, not the storage provider, not the authors
   > of this code. Whoever has the key and the bucket can read every chat.

3. Create a check at a monitor that raises an alarm when it is _not_ called
   (Healthchecks.io, Better Stack, Uptime Kuma, Cronitor): a period of one
   day, a grace of two hours. Put its address in `BACKUP_HEARTBEAT_URL`.
4. In `production.env`, fill in the `BACKUP_*` values and add `backups` to
   `COMPOSE_PROFILES`, then deploy (or `docker compose ... up -d`). The first
   backup starts at once: watch it with `docker compose ... logs -f backup`.
5. If section 18 deploys to this server, install its `deploy/vm/deploy.sh`
   again: a recovery needs the version that knows the `recovering` file.

To turn it off again, take `backups` out of `COMPOSE_PROFILES` and remove the
container with its volume: `docker compose ... rm --stop --force --volumes
backup`.

| Variable                                                                                                | Value                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BACKUP_ENCRYPTION_KEY`                                                                                 | 32 bytes in base64. To change it, put the new one first and keep the old after a comma until its backups expired: `new,old`. If the old one is lost, use a new prefix |
| `BACKUP_S3_ENDPOINT`, `_REGION`, `_BUCKET`, `_ACCESS_KEY_ID`, `_SECRET_ACCESS_KEY`, `_FORCE_PATH_STYLE` | Where backups go, like the app's `S3_*` (section 5). The app's own bucket is refused                                                                                  |
| `BACKUP_S3_PREFIX`                                                                                      | A folder in it. Each deployment that shares the bucket needs its own                                                                                                  |
| `BACKUP_AT`                                                                                             | The daily time, UTC. Default `03:00`                                                                                                                                  |
| `BACKUP_KEEP_DAYS`                                                                                      | Default 30. The seven newest good backups stay whatever their age; of those that failed their test, only the newest three. `0` removes nothing                        |
| `BACKUP_FILES`                                                                                          | Default `true`. `false` leaves the files out (only if the bucket has versioning of its own)                                                                           |
| `BACKUP_HEARTBEAT_URL`                                                                                  | Asked (GET) after every good backup                                                                                                                                   |
| `BACKUP_MAX_AGE_HOURS`                                                                                  | Default 26: when `status` calls the newest good backup too old                                                                                                        |

**Against an attacker on the server.** The service's key can delete backups,
since it removes old ones. To keep them out of reach of whoever takes over the
server, add a bucket lock rule at R2 for as long as you want to be able to go
back, and set `BACKUP_KEEP_DAYS=0`: the job then never tries to delete.
Nothing expires by itself then. A lifecycle rule on `<prefix>/db/` can do
that, but it also removes the last good backup if new ones stop coming. Never
expire `<prefix>/files/` by age: old copies belong to new backups too.
The app's own container is given none of these values.

### Noticing that backups stopped

- **The heartbeat** is the one that matters: it is sent only after a backup
  was restored and compared, so a full disk, a wrong key, a dead container
  and a dead server all look the same to the monitor, and it tells you.
- `docker compose ... exec backup node scripts/backup.mts status` exits 1
  when the newest good backup is older than 26 hours, for a monitor that runs
  commands.
- A failed run says why in `docker compose ... logs backup`, and is tried
  again after 1, 2, 4 and then every 8 hours. It never stops the app, and old backups are removed
  only after a new good one.
- `the list of files of <id> cannot be read` means a damaged object or a
  missing old key. Nothing is removed until that is settled: add the key, or,
  if that one backup is damaged for good, delete its `db/<id>*` objects.

### What "restored and equal" means

The original is described inside the same snapshot `pg_dump` reads, so the
two can be compared exactly although the app keeps writing. The restored copy
must match in:

- every table's number of rows, and a hash of their content;
- every definition: columns, defaults, constraints, indexes, triggers (and
  whether they are switched on), functions, views, types; in the app's schema
  and both of the Workflow SDK's;
- the sequences, which may be ahead but never behind;
- the credit ledger: the totals granted and charged, and every account's
  balance.

Then every listed file must have its copy, and 25 random ones that the
database refers to are opened and compared with the SHA-256 it recorded.

**Lost files.** When the database still refers to a file the app's bucket no
longer has, the log says `LOST FILES`, its last copy is kept for as long as
that is so, and the heartbeat is left out once for each new loss, so the
monitor tells you. `restore-files latest` puts back what has a copy.

Not in a backup: the server's settings and roles, `production.env`, and
grants (everything belongs to the one user). A backup reflects the moment it
was taken: up to a day of work can be lost. For less, add WAL archiving
(pgBackRest, WAL-G) beside this.

### What it costs

- **Time and locks.** Reading does not block the app. A migration waits until
  the dump is done, so a deploy at that moment takes longer.
- **Disk.** The test restore needs free space of twice the database plus
  1 GB; without it the backup is not even begun, rather than fill the live
  database's disk. It gets at most 1 GB of memory and yields the processor to the app.
- **Privacy.** What someone deletes stays in the backups until they expire
  (`BACKUP_KEEP_DAYS`). The privacy policy says about 30 days
  (`src/content/legal/privacy.mdx`): change both together.

### Recovering from a disaster

This is not the daily test. The test throws its copy away; these steps make a
backup the app's database. **A backup is only ever restored into an empty
database**: the script checks, and refuses anything else. So nothing here can
overwrite what is left of the old one, and you never have to empty anything.

Work in a root shell on the server (`sudo -i`): the files are root's, and
`sudo` before each command would lose the variables below.

**First, keep deploys out** (section 18). A deploy in the middle would migrate
the empty database, or start the app on half of the data. This waits for one
that is running:

```bash
cd /srv/next-ai-boilerplate && sudo -u deploy flock deploy.lock touch recovering
```

While that file exists a deploy only puts its release in place, says so and
fails: it touches neither the database nor the services.

`$dc` stands for the compose command with its files. On a server set up by
section 18 (in case A only after its deploy below, which creates `current`;
again if another release arrives meanwhile):

```bash
cd /srv/next-ai-boilerplate
export APP_IMAGE=next-ai-boilerplate APP_VERSION=$(basename "$(readlink current)")
dc="docker compose --project-name next-ai-boilerplate --file current/deploy/docker-compose.production.yml --env-file production.env"
```

With the compose file of section 2: `dc="docker compose -f
deploy/docker-compose.production.yml --env-file deploy/production.env"`.

**A. The server is gone.** Prepare a new one (sections 1 to 3, or 18's "On
the VM, once"), with the saved `production.env`: the _same_
`BETTER_AUTH_SECRET` (two-step verification secrets are encrypted with it),
`WORKFLOW_POSTGRES_ENCRYPTION_KEYS` and `BACKUP_*`. Use the release the backup
was made by, or a newer one:

- with section 18, create the `recovering` file, point `DEPLOY_HOST`
  and `DEPLOY_KNOWN_HOSTS` at the new server and run the Deploy workflow. It ends as failed, with `nothing was
  migrated or started`, and now the images and `current` are there;
- without it, build the images (`$dc build`).

Then start only the database, and with `vm-storage` the store:

```bash
$dc up -d --wait postgres          # with vm-storage: postgres s3
$dc run --rm --no-deps s3-init     # with vm-storage only
```

**B. The server is there, the data is damaged** (deleted by mistake, a bad
migration). Stop what writes, and make an empty database beside the damaged
one, which stays as it is. The disk must have room for both (`df -h`):

```bash
$dc stop app backup
$dc exec postgres createdb -U app app_restored
```

**Then, for both:**

1. In `production.env`, set `RESTORE_DATABASE_URL` to the empty database: for
   A the value of `DATABASE_URL`, for B the same with `/app_restored` at the
   end. (In the file rather than on the command line, where the password
   would stay in the shell's history.)
2. Choose a backup by its time, from before the damage, and with a size that
   fits: a server that ran empty for a day has a verified backup of nothing.

   ```bash
   $dc run --rm --no-deps backup node scripts/backup.mts list
   $dc run --rm --no-deps backup node scripts/backup.mts restore <id>
   ```

   It must end with `restored and equal` and `restored, as of ...`. Anything
   else: the restore did not happen, or must not be used; the message says
   which.
3. Put back the files. It only adds what the app's bucket lacks:

   ```bash
   $dc run --rm --no-deps backup node scripts/backup.mts restore-files <id>
   ```

4. In `production.env`: remove `RESTORE_DATABASE_URL`, set `SYNC_EPOCH` to a
   new value (browsers hold chats from after the backup; section 7), and in
   case B point `DATABASE_URL` and `WORKFLOW_POSTGRES_URL` at `/app_restored`.
5. Decide about the sessions. Those ended since the backup (a changed
   password, a stolen device) are valid again. To sign everyone out:

   ```bash
   $dc exec postgres psql -U app -d <the restored database> -c 'delete from session'
   ```

6. Remove the `recovering` file and start everything: `$dc up -d --wait`. The `migrate` service applies what is
   newer than the backup. Sign in, open a chat with an attachment, send a
   message, look at `/admin/usage`. Then make a backup of what you have now:
   `$dc exec backup node scripts/backup.mts run`.
7. In case B, drop the old database only when you are sure:
   `$dc exec postgres dropdb -U app app`.

**What the time since the backup did is undone, on our side only.** Go
through what other systems remember:

- Answers that were being written when the backup was taken continue when the
  app starts. An approved action in one of them (an email through a
  connection) can happen a second time.
- Accounts and chats deleted since are back; people banned since are not.
  Delete and ban again.
- Subscriptions are corrected from Creem by the daily sweep. A credit pack
  bought since is unknown here: resend its webhook from Creem's dashboard, or
  grant the credits by hand.

**One thing out of a backup** (a chat someone deleted): `decrypt` writes the
plain `pg_dump` archive to stdout, for `pg_restore` into a scratch database on
your own machine. That file is every user's chats: delete it afterwards.

## Go-live checklist

- [ ] `siteConfig` (`src/config/site.ts`) has the real product name, company, email address and jurisdiction; a lawyer has read `/privacy` and `/terms`, and the list of providers in the privacy policy matches the keys this deployment has.
- [ ] `https://app.example.com/` signed out is the landing page; [isitagentready.com](https://isitagentready.com) finds robots.txt, the sitemap, Link headers, Markdown, content signals, the skill and the API catalog. If it does not, check that Cloudflare's own bot settings (AI Crawl Control, Bot Fight Mode, managed robots.txt) are not answering in the app's place.
- [ ] `sitemap.xml` submitted in Google Search Console and Bing Webmaster Tools.
- [ ] DNS for `app.example.com` points at the tunnel; `https://app.example.com/api/health` answers `{"status":"ok"}`.
- [ ] A POST to `https://app.example.com/.well-known/workflow/v1/flow` gets Cloudflare's block page (WAF rule, recommended) or a 404 (the request guard).
- [ ] `TRUST_CLOUDFLARE_PROXY=true`, and the logs never show `TRUST_CLOUDFLARE_PROXY=false`; `BETTER_AUTH_URL` and `NEXT_PUBLIC_APP_URL` are the https origin.
- [ ] Every secret generated fresh (auth, tool approval, Postgres, workflow encryption key) and stored somewhere other than the server.
- [ ] Real Turnstile keys; sign-up shows the widget and passes.
- [ ] Sign up with a real address: the verification email arrives from your domain (Resend), the link opens the app.
- [ ] Upload an image in a chat and reload: it is served (R2 works).
- [ ] Attach a Word file in a chat: its card shows its pages, the answer reads it, and its download is the file you attached (the converter works).
- [ ] `AI_MOCK=false` and `ANTHROPIC_API_KEY` set; a chat answers; `/admin/usage` shows the call with a cost.
- [ ] `TINYFISH_API_KEY` set; ask something recent: the thinking block shows the searches and the answer lists its sources.
- [ ] The first admin granted (`node scripts/admin.mts grant <email>` in the migrate image, section 13), with two-step verification on and a passkey added; `/admin` opens for them after the passkey check and is a "Page not found" for a normal account.
- [ ] Work through "Never run against real Claude" in docs/architecture.md.
- [ ] Dictation (if `SONIOX_API_KEY` is set): `SONIOX_REGION` matches the project's region; dictate a sentence and see the text appear; attach a voice note and a phone video and ask about them, then check that Soniox's console lists no files or transcriptions; `/admin/usage` shows a `soniox/stt-rt-v6` call; Soniox is in the privacy policy.
- [ ] Billing (if `CREEM_API_KEY` is set): the key is the live store's, `pnpm billing:provision` says `exists` six times, the webhook endpoint is registered and its secret set; buy the cheapest plan with a real card, see the plan and its credits, then `pnpm billing:drift` reports no drift; refund and cancel that purchase in Creem's dashboard and see the plan end.
- [ ] Analytics (if `NEXT_PUBLIC_POSTHOG_KEY` is set): the region is the one you chose; sign in and see your person, a recording (readable, passwords masked) and an AI trace; delete a test account and see its person go within two hours; an error's stack trace names our source files; billing limits and alerts set.
- [ ] Anthropic console: monthly spend limit and an alert below it set (the app has no cap of its own).
- [ ] `docker compose restart app` during an answer: the answer completes.
- [ ] Backups (section 19): `COMPOSE_PROFILES` has `backups`; `docker compose logs backup` shows a backup `restored and equal` and `done`, and never `LOST FILES`; the monitor got its heartbeat, and tells you when you stop the service.
- [ ] `BACKUP_ENCRYPTION_KEY` and a copy of `production.env` are kept somewhere that survives this server, and one recovery (section 19) was followed on another machine.
- [ ] `migrate` ran (`docker compose logs migrate` ends with the workflow bootstrap's success line).
