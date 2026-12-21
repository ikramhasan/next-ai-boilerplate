#!/usr/bin/env bash
# Boots the production images the way a deployment does and checks they work:
#
#   scripts/smoke-test-image.sh <app image> <migrate image>
#
# On a private network with a fresh Postgres: the migrate image applies every
# migration, the app starts against it with throwaway configuration, and then
#
# - /api/health (liveness) and /api/health/ready (database) answer 200;
# - the server runs as a non-root user;
# - no .env file was baked into the image;
# - on SIGTERM the server shuts down in order and exits 0 within the
#   20 seconds docs/deployment.md promises.
#
# CI runs it on every pull request (.github/workflows/ci.yml, "Docker images").
# Everything it starts is removed on exit.
set -euo pipefail

if [[ $# -ne 2 ]]; then
  echo "Usage: $0 <app image> <migrate image>" >&2
  exit 2
fi
app_image=$1
migrate_image=$2

run_id="smoke-$$-$RANDOM"
network=$run_id
db=$run_id-db
app=$run_id-app

cleanup() {
  local status=$?
  if [[ $status -ne 0 ]]; then
    echo "--- app logs" >&2
    docker logs "$app" >&2 2>&1 || true
  fi
  docker rm --force "$app" "$db" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
  exit "$status"
}
trap cleanup EXIT

fail() {
  echo "::error::$*" >&2
  exit 1
}

database_url="postgres://app:app@$db:5432/app"

docker network create "$network" >/dev/null
docker run --detach --name "$db" --network "$network" \
  --env POSTGRES_USER=app --env POSTGRES_PASSWORD=app --env POSTGRES_DB=app \
  postgres:18.7-alpine >/dev/null

# Over TCP: while the image sets the database up it runs a temporary server
# on its socket only, which answers pg_isready and then stops for the real
# one. Asked on the socket, the first answer could come from that server and
# the check after the loop land in the gap ("Postgres did not start").
postgres_ready() {
  docker exec "$db" pg_isready -h 127.0.0.1 -U app -d app >/dev/null 2>&1
}

echo "Waiting for Postgres"
for _ in $(seq 1 60); do
  if postgres_ready; then
    break
  fi
  sleep 1
done
postgres_ready || fail "Postgres did not start"

echo "Applying migrations with $migrate_image"
docker run --rm --network "$network" \
  --env DATABASE_URL="$database_url" \
  "$migrate_image"

echo "Applying them again (must be a no-op)"
docker run --rm --network "$network" \
  --env DATABASE_URL="$database_url" \
  "$migrate_image"

echo "Starting $app_image"
docker run --detach --name "$app" --network "$network" \
  --publish 127.0.0.1::3000 \
  --env DATABASE_URL="$database_url" \
  --env WORKFLOW_TARGET_WORLD=@workflow/world-postgres \
  --env WORKFLOW_POSTGRES_URL="$database_url" \
  --env WORKFLOW_POSTGRES_ENCRYPTION_KEYS='[{"id":"smoke","from":"2026-01-01T00:00:00Z","key":"c21va2UtdGVzdC1vbmx5LWtleS0zMi1ieXRlcyEhISE="}]' \
  --env BETTER_AUTH_SECRET=smoke-test-only-secret-not-used-anywhere \
  --env BETTER_AUTH_URL=http://localhost:3000 \
  --env TOOL_APPROVAL_SECRET=smoke-test-only-secret-not-used-anywhere \
  --env TRUST_CLOUDFLARE_PROXY=false \
  --env S3_ENDPOINT=http://s3.invalid:9000 \
  --env S3_ACCESS_KEY_ID=smoke \
  --env S3_SECRET_ACCESS_KEY=smoke \
  --env S3_BUCKET=smoke \
  --env DOCUMENT_CONVERTER_URL=http://converter.invalid:3000 \
  --env SMTP_HOST=smtp.invalid \
  --env SMTP_PORT=25 \
  --env 'EMAIL_FROM=Smoke <no-reply@localhost>' \
  --env TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA \
  --env AI_MOCK=true \
  "$app_image" >/dev/null

port=$(docker port "$app" 3000/tcp | head -n 1 | sed 's/.*://')
base="http://127.0.0.1:$port"

echo "Waiting for $base/api/health/ready"
ready=false
for _ in $(seq 1 90); do
  if [[ "$(docker inspect --format '{{.State.Running}}' "$app")" != true ]]; then
    fail "The app container exited during startup"
  fi
  if curl --silent --fail --output /dev/null "$base/api/health/ready"; then
    ready=true
    break
  fi
  sleep 1
done
[[ $ready == true ]] || fail "The app did not become ready within 90 seconds"
curl --silent --fail --output /dev/null "$base/api/health" || fail "/api/health did not answer 200"

uid=$(docker exec "$app" id -u)
[[ $uid != 0 ]] || fail "The server runs as root"

if docker exec "$app" sh -c 'ls -a /app | grep -q "^\.env"'; then
  fail "An .env file was baked into the image"
fi

echo "Stopping with SIGTERM"
started=$(date +%s)
docker stop --time 25 "$app" >/dev/null
elapsed=$(($(date +%s) - started))
exit_code=$(docker inspect --format '{{.State.ExitCode}}' "$app")
[[ $exit_code == 0 ]] || fail "The server exited with $exit_code on SIGTERM (expected 0)"
((elapsed <= 21)) || fail "Shutdown took ${elapsed}s (expected at most 20)"

echo "Image smoke test passed: ready, non-root (uid $uid), no .env, clean shutdown in ${elapsed}s."
