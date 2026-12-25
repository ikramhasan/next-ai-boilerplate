#!/usr/bin/env bash
# Backs up, restores and attacks a real database with the production image:
#
#   scripts/test-backup-image.sh <migrate image>
#
# On a private network of its own, with its own Postgres and object store:
#
# - a backup taken while the database keeps changing restores to exactly what
#   the dump saw, and its files open to the bytes the database recorded;
# - a copy that lacks a row, a trigger or a constraint is noticed, and so is
#   an object that was cut short, swapped or encrypted with another key;
# - a restore refuses every database that is not empty, and leaves it as it
#   was; into an empty one it works, and migrations then find nothing to do;
# - a file the app's bucket lost keeps its copy and is reported, a deleted one is
#   not;
# - the scheduler, killed in the middle of a run, removes the readable copy, and
#   started again it makes up for the missed backup, once;
# - no secret is in a process's arguments or in the logs, nothing readable is
#   in the store, and nothing stays behind in the work directory.
#
# CI runs it on every pull request (.github/workflows/ci.yml, "Docker images").
# Everything it starts is removed on exit.
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "Usage: $0 <migrate image>" >&2
  exit 2
fi
image=$1
here=$(cd "$(dirname "$0")" && pwd)

run_id="backup-test-$$-$RANDOM"
network=$run_id
db=$run_id-db
s3=$run_id-s3
runner=$run_id-runner
scheduler=$run_id-scheduler
scratch=$(mktemp -d)
logs=$scratch/logs
top=$scratch/top
output=$scratch/main
touch "$logs" "$top"
background=()
watcher=

cleanup() {
  local status=$?
  [[ -z $watcher ]] || kill "$watcher" 2>/dev/null || true
  [[ ${#background[@]} == 0 ]] || kill "${background[@]}" 2>/dev/null || true
  if [[ $status -ne 0 ]]; then
    tail -n 30 "$scratch"/{main,copies,occupied,recovery,schedule} >&2 2>/dev/null || true
  fi
  docker rm --force --volumes "$runner" "$scheduler" "$db" "$s3" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
  rm -rf "$scratch"
  exit "$status"
}
trap cleanup EXIT

fail() {
  echo "::error::$*" >&2
  exit 1
}
step() { echo "[${SECONDS}s] $*"; }

password="db-secret-$RANDOM$RANDOM"
s3_secret="s3-secret-$RANDOM$RANDOM"
key=$(head -c 32 /dev/urandom | base64)
other_key=$(head -c 32 /dev/urandom | base64)
server="postgres://app:$password@$db:5432"

docker network create "$network" >/dev/null
docker run --detach --name "$db" --network "$network" \
  --env POSTGRES_USER=app --env POSTGRES_PASSWORD="$password" --env POSTGRES_DB=app \
  postgres:18.7-alpine >/dev/null
docker run --detach --name "$s3" --network "$network" \
  --env RUSTFS_ACCESS_KEY=backup-test --env RUSTFS_SECRET_KEY="$s3_secret" \
  --env RUSTFS_ADDRESS=0.0.0.0:9000 --env RUSTFS_CONSOLE_ENABLE=false \
  rustfs/rustfs:1.0.7 >/dev/null

sql() { docker exec -i "$db" psql -U app -d "${2:-app}" -v ON_ERROR_STOP=1 -qAt -c "$1"; }
rc() { docker exec "$s3" rc "$@"; }

step "Waiting for Postgres and the store"
for _ in $(seq 1 60); do
  if docker exec "$db" pg_isready -h 127.0.0.1 -U app -d app >/dev/null 2>&1 \
    && docker exec "$s3" curl -fsS http://127.0.0.1:9000/health/ready >/dev/null 2>&1; then
    break
  fi
  sleep 1
done
rc alias set t http://127.0.0.1:9000 backup-test "$s3_secret" >/dev/null
for bucket in app store recovered; do
  rc bucket create "t/$bucket" >/dev/null
done

# The compose service's container: the same limits, the same variables.
service() { # service <name> [docker options ...] -- <command ...>
  local name=$1 options=()
  shift
  while [[ $1 != -- ]]; do
    options+=("$1")
    shift
  done
  shift
  docker run --detach --init --name "$name" --network "$network" \
    --read-only --tmpfs /tmp --volume /work --memory 1g --cap-drop ALL \
    --security-opt no-new-privileges:true \
    --env DATABASE_URL="$server/app" \
    --env WORKFLOW_POSTGRES_URL="$server/app" \
    --env S3_ENDPOINT="http://$s3:9000" --env S3_REGION=us-east-1 \
    --env S3_ACCESS_KEY_ID=backup-test --env S3_SECRET_ACCESS_KEY="$s3_secret" \
    --env S3_BUCKET=app \
    --env BACKUP_S3_ENDPOINT="http://$s3:9000" --env BACKUP_S3_REGION=us-east-1 \
    --env BACKUP_S3_ACCESS_KEY_ID=backup-test \
    --env BACKUP_S3_SECRET_ACCESS_KEY="$s3_secret" \
    --env BACKUP_S3_BUCKET=store --env BACKUP_S3_PREFIX=production \
    --env BACKUP_ENCRYPTION_KEY="$key" \
    "${options[@]}" "$image" "$@" >/dev/null
}
# Most of the test runs commands in one that does nothing by itself.
service "$runner" -- sleep infinity

# backup [-e NAME=value ...] <command> ...: the output goes to $output.
backup() {
  local options=()
  while [[ ${1:-} == -e ]]; do
    options+=(--env "$2")
    shift 2
  done
  local status=0
  docker exec "${options[@]}" "$runner" node scripts/backup.mts "$@" \
    >"$output" 2>&1 || status=$?
  cat "$output" >>"$logs"
  return "$status"
}
refuses() { # refuses <expected text> <backup arguments ...>
  local expected=$1
  shift
  if backup "$@"; then
    fail "Should have been refused: $*"
  fi
  grep -qF -- "$expected" "$output" || fail "Refused without saying \"$expected\": $*"
}
newest() { backup list && tail -n 1 "$output" | cut -f 1; }

step "Migrating and filling the database"
(
  docker exec "$runner" node scripts/db-migrate.mts >"$output" 2>&1
  docker exec -i "$db" psql -U app -d app -v ON_ERROR_STOP=1 -qAt \
    <"$here/backup/test-seed.sql" >/dev/null
) &
background+=("$!")
# Five files, with the hash the database records for each.
docker exec "$s3" sh -ec '
  mkdir -p /tmp/files/attachments
  for n in 1 2 3 4 5; do
    head -c $((n * 700000)) /dev/urandom > /tmp/files/attachments/$n
    rc object copy /tmp/files/attachments/$n t/app/attachments/$n >/dev/null
  done'
wait "${background[@]}" || fail "The database could not be filled"
background=()
for n in 1 2 3 4 5; do
  hash=$(docker exec "$s3" sha256sum "/tmp/files/attachments/$n" | cut -d' ' -f1)
  sql "insert into attachment (user_id, storage_key, filename, media_type, byte_size, content_hash, status)
       select id, 'attachments/$n', 'f', 'application/pdf', $((n * 700000)), '$hash', 'ready' from \"user\" limit 1"
done

step "Backing up while the database keeps changing"
(
  upload=100
  while [[ ! -e $scratch/stop ]]; do
    # Files uploaded meanwhile: they are not lost, only newer than the backup.
    upload=$((upload + 1))
    echo "$upload" >"$scratch/uploads"
    docker exec "$s3" sh -c "echo $upload > /tmp/up && rc object copy /tmp/up t/app/attachments/$upload" >/dev/null 2>&1 || continue
    sql "insert into attachment (user_id, storage_key, filename, media_type, byte_size, content_hash, status)
           select id, 'attachments/$upload', 'f', 'text/plain', 4, encode(sha256(('$upload' || chr(10))::bytea), 'hex'), 'ready' from \"user\" limit 1;
         insert into message (id, chat_id, role, parts, status)
           select gen_random_uuid(), id, 'user', '[]', 'completed' from chat order by random() limit 20;
         insert into credit_grant (user_id, kind, amount_micros)
           select id, 'admin', 1000000 from \"user\" order by random() limit 5;
         update model_call set credit_micros = credit_micros + 1
           where id in (select id from model_call order by random() limit 5);
         delete from chat where id in (select id from chat order by random() limit 1);
         select graphile_worker.add_job('live', '{}')" >/dev/null 2>&1 || true
    sleep 0.2
  done
) &
background+=("$!")
(while docker top "$runner" -eo pid,args >>"$top"; do sleep 0.2; done) &
watcher=$!
# Grants are only ever added; messages also go with their chats.
before=$(sql 'select count(*) from credit_grant')
backup run || fail "The backup failed"
after=$(sql 'select count(*) from credit_grant')
touch "$scratch/stop"
wait "${background[@]}" || fail "The writer failed"
background=()
[[ $before != "$after" ]] || fail "Nothing was written during the backup"
grep -q 'restored and equal: .*the credit ledger' "$output" || fail "Nothing was compared"
grep -Eq '[0-9]+ files present, ([5-9]|[1-9][0-9]) opened and equal' "$output" || fail "The files were not checked"
if grep -q 'LOST FILES' "$output"; then
  fail "Files uploaded during the backup were taken for lost"
fi
# Only the five from here on.
sql "delete from attachment where byte_size = 4"
docker exec "$s3" sh -c "for n in \$(seq 101 $(cat "$scratch/uploads")); do rc object remove t/app/attachments/\$n; done" >/dev/null 2>&1 || true
good=$(newest)
backup status || fail "status does not see the backup"

step "Nothing readable in the store, nothing left behind"
docker exec "$s3" sh -ec 'rc cp --recursive t/store/ /tmp/store/ >/dev/null 2>&1 || rc object copy --recursive t/store/ /tmp/store/ >/dev/null'
[[ $(docker exec "$s3" sh -c 'find /tmp/store -type f | wc -l') -ge 8 ]] || fail "The store could not be read"
if docker exec "$s3" grep -rqE 'plaintext-canary|PGDMP|credit_grant|attachments/1' /tmp/store; then
  fail "The store holds something readable"
fi
[[ -z $(docker exec "$runner" ls -A /work) ]] || fail "The work directory is not empty"

step "A second backup, of a database that lost something"
sql "delete from credit_grant where id in (select id from credit_grant limit 1);
     drop trigger $(sql "select quote_ident(tgname) || ' on ' || tgrelid::regclass from pg_trigger where not tgisinternal and tgrelid = 'message'::regclass limit 1");
     alter table chat drop constraint $(sql "select quote_ident(conname) from pg_constraint where conrelid = 'chat'::regclass and contype = 'f' limit 1")"
backup run || fail "The second backup failed"
grep -q '5 files, 0 of them new' "$output" || fail "Files were copied again"
lossy=$(newest)

step "Files the app's bucket lost keep their copies"
rc object remove t/app/attachments/2 >/dev/null
rc object remove t/app/attachments/3 >/dev/null
sql "delete from attachment where storage_key = 'attachments/3'"
backup run || fail "The third backup failed"
grep -q 'refers to 1 files the app' "$output" || fail "A lost file went unnoticed, or a deleted one was taken for lost"
grep -q 'no heartbeat this time' "$output" || fail "A loss did not hold the heartbeat back"
grep -q '4 files present' "$output" || fail "The lost file is not on the new list"
lost=$(newest)
# Forgeries only the key's holder can make: what the good backup claims to
# hold, over the dump that lacks it; and an object under another's name.
docker exec "$runner" node --input-type=module -e "
  import { backupStorage, encryptionKeys } from './scripts/backup/config.mts';
  import { open, seal } from './scripts/backup/seal.mts';
  import { Store } from './scripts/backup/storage.mts';
  const store = new Store(backupStorage(), new AbortController().signal);
  const keys = encryptionKeys();
  const read = async (id) => open((await store.get('db/' + id)).body, { keys, context: 'db:' + id });
  const forged = '20200101T000000Z-aaaaaa';
  const { head } = await read('$good');
  const { body } = await read('$lossy');
  await store.put('db/' + forged, seal(body, { key: keys[0], context: 'db:' + forged, head }));
  await store.put('db/20200102T000000Z-bbbbbb', (await store.get('db/$good')).body);
  const whole = [];
  for await (const part of (await store.get('db/$good')).body) whole.push(part);
  const bytes = Buffer.concat(whole);
  // Cut exactly between two chunks: only the final mark tells.
  await store.put('db/20200103T000000Z-cccccc', [bytes.subarray(0, 48 + 1048592)]);
"

# From here on nothing writes to the live database, so these parts run side by side. Each keeps its own output.
damaged_copies() {
output=$scratch/copies
refuses "table public.credit_grant has" verify 20200101T000000Z-aaaaaa
grep -q 'trigger public.message.* is missing' "$output" || fail "A missing trigger went unnoticed"
grep -q 'constraint public.chat.* is missing' "$output" || fail "A missing constraint went unnoticed"
grep -q "credit ledger: credits granted differs" "$output" || fail "The ledger's difference went unnoticed"
refuses "damaged, cut short or not the one" verify 20200102T000000Z-bbbbbb
refuses "damaged, cut short or not the one" verify 20200103T000000Z-cccccc
refuses "encrypted with another key" -e "BACKUP_ENCRYPTION_KEY=$other_key" verify "$good"
backup -e "BACKUP_ENCRYPTION_KEY=$other_key,$key" verify "$good" || fail "An old key in the list was not tried"
}

occupied_databases() {
output=$scratch/occupied
state() {
  docker exec "$db" sh -c "pg_dump -U app --restrict-key=same '$1' | sha256sum"
}
live=$(state app)
refuses "RESTORE_DATABASE_URL is not set" restore "$good"
refuses "is not empty" -e "RESTORE_DATABASE_URL=$server/app" restore "$good"
# libpq would follow dbname to the live database, after a check of the empty one.
sql 'create database empty'
refuses 'has the parameter "dbname"' -e "RESTORE_DATABASE_URL=$server/empty?dbname=app" restore "$good"
refuses 'has the parameter "hostaddr"' -e "RESTORE_DATABASE_URL=$server/empty?hostaddr=127.0.0.1" restore "$good"
local number=0 untouched
for content in 'create schema other' 'create type mood as enum ()' \
  "create function f() returns int language sql as 'select 1'" \
  'create table t ()' 'create sequence s' 'select lo_create(1)' \
  'create view v as select 1' 'create extension pg_trgm'; do
  number=$((number + 1))
  sql "create database occupied$number"
  sql "$content" "occupied$number" >/dev/null
  untouched=$(state "occupied$number")
  refuses "is not empty" -e "RESTORE_DATABASE_URL=$server/occupied$number" restore "$good"
  [[ $(state "occupied$number") == "$untouched" ]] || fail "A refused database changed: $content"
done
[[ $(state app) == "$live" ]] || fail "The live database changed"

}

recovery() {
output=$scratch/recovery
sql 'create database recovered'
# Damaged beyond its middle: refused before anything is written.
refuses "damaged, cut short or not the one" -e "RESTORE_DATABASE_URL=$server/recovered" restore 20200103T000000Z-cccccc
[[ $(sql "select count(*) from pg_class where relnamespace = 'public'::regnamespace" recovered) == 0 ]] || fail "A damaged backup was partly restored"
backup -e "RESTORE_DATABASE_URL=$server/recovered" restore "$good" || fail "The restore failed"
refuses "is not empty" -e "RESTORE_DATABASE_URL=$server/recovered" restore "$good"
docker exec --env DATABASE_URL="$server/recovered" --env WORKFLOW_POSTGRES_URL="$server/recovered" \
  "$runner" node scripts/db-migrate.mts >"$output" 2>&1 || fail "The restored database does not migrate"
grep -q 'app schema is up to date' "$output" || fail "The restored database lost its migration history"
# Its triggers work: a new message moves its chat's version on.
# (On stdin, so each statement commits: the trigger waits for the commit.)
moved=$(docker exec -i "$db" psql -U app -d recovered -v ON_ERROR_STOP=1 -qAt <<<"
  create temp table was as select entity_id, version from sync_state;
  insert into message (id, chat_id, role, parts, status) select gen_random_uuid(), id, 'user', '[]', 'completed' from chat limit 1;
  select count(*) from sync_state s join was using (entity_id) where s.version > was.version" 2>"$output") || fail "The restored database's triggers do not run"
[[ $moved == 1 ]] || fail "The sync trigger did not run in the restored database"

# Files are put back, never replaced.
backup -e S3_BUCKET=recovered restore-files "$good" || fail "The files were not restored"
grep -Eq 'put back ([5-9]|[0-9]{2,}) files, 0 were already there' "$output" || fail "Not every file was put back"
docker exec "$s3" sh -ec 'for n in 1 2 3 4 5; do rc cat t/recovered/attachments/$n | cmp - /tmp/files/attachments/$n; done' || fail "A file came back different"
backup -e S3_BUCKET=recovered restore-files "$good"
grep -Eq 'put back 0 files, [0-9]+ were already there' "$output" || fail "Files were written again"

backup restore-files "$lost" || fail "The lost file was not restored"
grep -q 'put back 1 files, 3 were already there' "$output" || fail "Not exactly the lost file was put back"
docker exec "$s3" sh -ec 'rc cat t/app/attachments/2 | cmp - /tmp/files/attachments/2' || fail "The lost file came back different"

# The plain archive can be read without this script.
docker exec "$runner" sh -c "node scripts/backup.mts decrypt '$good' | pg_restore --file=- " >"$scratch/plain.sql" 2>"$output" || fail "decrypt did not give a pg_dump archive"
grep -q 'plaintext-canary' "$scratch/plain.sql" || fail "decrypt did not give a pg_dump archive"

}

# The command the compose service runs, killed and stopped as Docker does it.
schedule() {
output=$scratch/schedule
in_schedule() {
  docker logs "$scheduler" >"$output" 2>&1
  grep -qF -- "$1" "$output"
}
await_log() {
  for _ in $(seq 1 300); do
    if in_schedule "$1"; then return; fi
    sleep 0.2
  done
  fail "The schedule never said \"$1\""
}
await_test_restore() {
  for _ in $(seq 1 300); do
    if docker exec "$scheduler" sh -c 'ls /work/*/data/postmaster.pid' >/dev/null 2>&1; then return; fi
    sleep 0.2
  done
  fail "The scheduled run never began its test restore"
}
service "$scheduler" --env BACKUP_S3_PREFIX=scheduled -- node scripts/backup.mts schedule
# Killed in the middle of its test restore: its readable copy goes.
await_test_restore
docker exec "$scheduler" pkill -KILL -f 'backup.mts run'
await_log "Next try in 1 h"
[[ -z $(docker exec "$scheduler" ls -A /work) ]] || fail "A killed run's copy is still there"
# Started again, it runs at once, as there is no good backup, and then waits.
docker restart "$scheduler" >/dev/null
await_log ": done"
[[ -z $(docker exec "$scheduler" ls -A /work) ]] || fail "The scheduled run left something"
docker restart "$scheduler" >/dev/null
sleep 3
docker logs "$scheduler" >"$output" 2>&1
[[ $(grep -c ': stored ' "$output") == 2 ]] || fail "It ran again although today's backup is good"
docker stop --time 25 "$scheduler" >/dev/null
[[ $(docker inspect --format '{{.State.ExitCode}}' "$scheduler") == 0 ]] || fail "It did not stop cleanly"
cat "$output" >>"$logs"
}

step "Damaged copies, occupied databases, a real recovery, the schedule"
parts=()
for part in damaged_copies occupied_databases recovery schedule; do
  ("$part") &
  parts+=("$!")
done
background=("${parts[@]}")
for part in "${parts[@]}"; do
  wait "$part" || fail "A part failed (above)"
done
background=()
[[ -z $(docker exec "$runner" ls -A /work) ]] || fail "A test restore left something in the work directory"

kill "$watcher" && watcher=
step "No secret in arguments or logs"
for program in pg_dump pg_restore initdb "restore $good"; do
  grep -qF -- "$program" "$top" || fail "Never saw $program run"
done
for secret in "$password" "$s3_secret" "$key" plaintext-canary; do
  if grep -qF -- "$secret" "$logs" "$top"; then
    fail "A secret or a user's text is in the logs or a process's arguments"
  fi
done

step "Backup test passed."
