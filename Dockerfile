# syntax=docker/dockerfile:1
#
# The production image: Next.js standalone output on Node.js, non-root, with
# a healthcheck. Two targets:
#
#   app      (default)  the server: `docker build -t myapp .`
#   migrate             applies database migrations and the workflow tables
#                       bootstrap, then exits (it also carries the admin CLI
#                       and the backup job):
#                       `docker build --target migrate -t myapp-migrate .`
#
# Build arguments are public values baked into the browser bundle; nothing
# secret is needed (or included) at build time (one optional build secret
# uploads source maps). Every other variable is read
# when the container starts. See docs/deployment.md.

# Node.js 24 on Alpine, pinned by digest so a rebuild of the same commit gets
# the same base; Dependabot moves the digest (.github/dependabot.yml). The
# build and runtime stages must name the same image.
FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    NEXT_TELEMETRY_DISABLED=1 \
    # No git hooks inside an image.
    LEFTHOOK=0 \
    CI=true
# The version pinned in package.json's `packageManager`.
RUN npm install --global --no-fund --no-audit --no-update-notifier pnpm@11.10.0
WORKDIR /app

# --- Dependencies ------------------------------------------------------------
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Fixes applied to installed packages (`patchedDependencies`).
COPY patches ./patches
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile

# --- Build -------------------------------------------------------------------
FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Inlined into the browser bundle, so fixed per image.
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_TURNSTILE_SITE_KEY
# Optional: analytics (docs/deployment.md, "Analytics").
ARG NEXT_PUBLIC_POSTHOG_KEY
ARG NEXT_PUBLIC_POSTHOG_HOST
ARG POSTHOG_PROJECT_ID
ARG POSTHOG_APP_HOST
ARG APP_RELEASE
ENV NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL} \
    NEXT_PUBLIC_TURNSTILE_SITE_KEY=${NEXT_PUBLIC_TURNSTILE_SITE_KEY} \
    NEXT_PUBLIC_POSTHOG_KEY=${NEXT_PUBLIC_POSTHOG_KEY} \
    NEXT_PUBLIC_POSTHOG_HOST=${NEXT_PUBLIC_POSTHOG_HOST} \
    POSTHOG_PROJECT_ID=${POSTHOG_PROJECT_ID} \
    POSTHOG_APP_HOST=${POSTHOG_APP_HOST} \
    APP_RELEASE=${APP_RELEASE} \
    # Every server variable is runtime-only; src/env.ts validates them when
    # the server starts instead.
    SKIP_ENV_VALIDATION=true
RUN test -n "$NEXT_PUBLIC_APP_URL" && test -n "$NEXT_PUBLIC_TURNSTILE_SITE_KEY" \
    || { echo "Set --build-arg NEXT_PUBLIC_APP_URL and NEXT_PUBLIC_TURNSTILE_SITE_KEY (docs/deployment.md)." >&2; exit 1; }
# Next.js's build cache survives between image builds in BuildKit's cache.
# The source map upload key is a build secret: in no layer, and optional.
RUN --mount=type=cache,id=next-build-cache,target=/app/.next/cache \
    --mount=type=secret,id=posthog_sourcemaps_key,env=POSTHOG_SOURCEMAPS_KEY \
    pnpm build \
    # Standalone output copies a .env file the build loaded; there is none
    # (.dockerignore), and none may ship.
    && rm -f .next/standalone/.env .next/standalone/.env.production \
    # The migration job's script, migrations and traced dependencies.
    && node scripts/bundle-migrate.mjs /app/.migrate

# --- Runtime base -------------------------------------------------------------
# What both shipped images start from. They run `node` and nothing else, so
# the package managers the Node image bundles (npm, npx, corepack, yarn) are
# removed, with the vulnerabilities their own dependencies bring; and Alpine's
# security fixes published since the base image was built are applied. CI
# scans both images (Trivy) and fails on a fixable high or critical one.
FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS runtime
RUN apk upgrade --no-cache \
    && rm -rf /usr/local/lib/node_modules /opt/yarn-* \
       /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
       /usr/local/bin/yarn /usr/local/bin/yarnpkg

# --- Migrations (one-shot) ---------------------------------------------------
FROM runtime AS migrate
# For the backup job (scripts/backup.mts): pg_dump and pg_restore, and the
# server itself with its extensions, which test restores run in. The major version is the one in
# docker-compose.yml (scripts/pinned-versions.test.mts). /work holds a test
# restore while it runs.
RUN apk add --no-cache \
      postgresql18=~18 postgresql18-client=~18 postgresql18-contrib=~18 \
    && install -d -o 1000 -g 1000 -m 0700 /work
ENV BACKUP_WORK_DIR=/work
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/.migrate ./
# The base image's `node` user, by number so a runtime can verify it is not
# root (Kubernetes' runAsNonRoot) without reading /etc/passwd.
USER 1000:1000
CMD ["node", "scripts/db-migrate.mts"]

# --- Server (default target) ------------------------------------------------
FROM runtime AS app
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    # The app shuts the workflow worker down in order, then exits
    # (src/server-startup.ts); Next.js leaves the signal to it.
    NEXT_MANUAL_SIG_HANDLE=true \
    # Listen on every interface. Docker sets HOSTNAME to the container id,
    # which would bind only the container's IP and break the workflow
    # worker's deliveries to http://localhost:$PORT.
    HOSTNAME=0.0.0.0
# `pnpm build` copies .next/static into the standalone output.
COPY --from=build --chown=1000:1000 /app/.next/standalone ./
# The base image's `node` user, by number (see the migrate stage).
USER 1000:1000
EXPOSE 3000
# Liveness only (no database): a database outage must not restart the app.
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
    CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/api/health`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# On SIGTERM the app stops its scheduler and workflow worker in order and
# exits 0 within 20 seconds (src/server-startup.ts); allow that in
# `docker stop -t` / compose `stop_grace_period`.
STOPSIGNAL SIGTERM
# The request guard (src/request-guard/, copied in by `pnpm build`) loads
# before the server: it closes the workflow routes to everything but this
# process's own worker, and records each request's peer address. The server
# refuses to start without it.
CMD ["node", "--import=./request-guard/preload.ts", "server.js"]
