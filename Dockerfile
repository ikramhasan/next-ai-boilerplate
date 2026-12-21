# syntax=docker/dockerfile:1
#
# The production image: Next.js standalone output on Node.js, non-root, with
# a healthcheck. Two targets:
#
#   app      (default)  the server: `docker build -t myapp .`
#   migrate             applies database migrations and the workflow tables
#                       bootstrap, then exits:
#                       `docker build --target migrate -t myapp-migrate .`
#
# Build arguments are public values baked into the browser bundle; nothing
# secret is needed (or included) at build time. Every other variable is read
# when the container starts. See docs/deployment.md.

ARG NODE_VERSION=24

FROM node:${NODE_VERSION}-alpine AS base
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
ENV NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL} \
    NEXT_PUBLIC_TURNSTILE_SITE_KEY=${NEXT_PUBLIC_TURNSTILE_SITE_KEY} \
    # Every server variable is runtime-only; src/env.ts validates them when
    # the server starts instead.
    SKIP_ENV_VALIDATION=true
RUN test -n "$NEXT_PUBLIC_APP_URL" && test -n "$NEXT_PUBLIC_TURNSTILE_SITE_KEY" \
    || { echo "Set --build-arg NEXT_PUBLIC_APP_URL and NEXT_PUBLIC_TURNSTILE_SITE_KEY (docs/deployment.md)." >&2; exit 1; }
# Next.js's build cache survives between image builds in BuildKit's cache.
RUN --mount=type=cache,id=next-build-cache,target=/app/.next/cache \
    pnpm build \
    # Standalone output copies a .env file the build loaded; there is none
    # (.dockerignore), and none may ship.
    && rm -f .next/standalone/.env .next/standalone/.env.production \
    # The migration job's script, migrations and traced dependencies.
    && node scripts/bundle-migrate.mjs /app/.migrate

# --- Migrations (one-shot) ---------------------------------------------------
FROM node:${NODE_VERSION}-alpine AS migrate
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/.migrate ./
USER node
CMD ["node", "scripts/db-migrate.mts"]

# --- Server (default target) ------------------------------------------------
FROM node:${NODE_VERSION}-alpine AS app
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
COPY --from=build --chown=node:node /app/.next/standalone ./
USER node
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
