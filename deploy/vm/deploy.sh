#!/usr/bin/env bash
# Deploys one commit of the app on a VM (docs/deployment.md, "Continuous
# deployment"). GitHub Actions builds the images (.github/workflows/deploy.yml);
# the VM only loads and starts them, so it never runs a Next.js build.
#
# Installed as /usr/local/bin/next-ai-boilerplate-deploy. The deploy user's CI
# key runs only this (`restrict,command="..."` in its authorized_keys), with the
# command and the commit's full SHA as the SSH command:
#
#   docker save <app>:<sha> <app>-migrate:<sha> | zstd | ssh deploy@<host> load <sha>
#   git archive --format=tar <sha> deploy/ | ssh deploy@<host> deploy <sha>
#
# Roll back to a release still on the server (the five newest are kept, with
# their images):
#
#   sudo -u deploy next-ai-boilerplate-deploy deploy <sha> < /dev/null
#
# Trust: the compose file comes from the repository, so whoever can push to
# main controls what runs here, as with any deploy pipeline. The key cannot
# open a shell.
set -euo pipefail

app=next-ai-boilerplate
root="/srv/$app"
keep_releases=5

usage() {
  echo "Usage: ssh deploy@<host> 'load <sha>' < images.tar.zst" >&2
  echo "       ssh deploy@<host> 'deploy <sha>' < deploy.tar  (git archive <sha> deploy/)" >&2
  exit 2
}

read -r verb sha extra <<< "${SSH_ORIGINAL_COMMAND:-$*}" || true
if [[ -n "${extra:-}" || ! "${sha:-}" =~ ^[0-9a-f]{40}$ ]]; then
  usage
fi

cd "$root"
exec 9> "$root/deploy.lock"
flock 9

images=("$app:$sha" "$app-migrate:$sha")

case "$verb" in
  load)
    echo "Loading the images of $sha"
    zstd --decompress --stdout | docker load --quiet
    if ! docker image inspect "${images[@]}" > /dev/null 2>&1; then
      echo "The archive did not hold ${images[*]}." >&2
      exit 1
    fi
    ;;

  deploy)
    if ! docker image inspect "${images[@]}" > /dev/null 2>&1; then
      cat > /dev/null
      echo "The images of $sha are not on this server: load them first." >&2
      exit 1
    fi
    if [ ! -f "$root/production.env" ]; then
      cat > /dev/null
      echo "$root/production.env is missing (docs/deployment.md, section 3)." >&2
      exit 1
    fi

    release="$root/releases/$sha"
    if [ -d "$release" ]; then
      cat > /dev/null
    else
      mkdir -p "$root/releases"
      staging="$(mktemp -d "$root/releases/.incoming.XXXXXX")"
      trap 'rm -rf "$staging"' EXIT
      chmod 0750 "$staging"
      tar -x -C "$staging"
      mv "$staging" "$release"
      trap - EXIT
    fi
    compose_file="$release/deploy/docker-compose.production.yml"
    if [ ! -f "$compose_file" ]; then
      echo "The release has no deploy/docker-compose.production.yml." >&2
      exit 1
    fi
    # The compose file reads `env_file: production.env` beside itself.
    ln -sfn "$root/production.env" "$release/deploy/production.env"

    # A recovery is under way (docs/deployment.md, "Recovering from a
    # disaster"): put the release in place, and touch neither the database
    # nor the services.
    if [ -e "$root/recovering" ]; then
      ln -sfn "$release" "$root/current"
      echo "$root/recovering exists: $sha is in place, but nothing was migrated or started." >&2
      exit 1
    fi

    compose=(docker compose --project-name "$app" --file "$compose_file" --env-file "$root/production.env")
    export APP_IMAGE="$app" APP_VERSION="$sha"

    # Migrations first, on their own: if they fail, the running app is left
    # as it is. (`up` runs the migrate service again; it finds nothing to do.)
    echo "Migrating the database"
    "${compose[@]}" run --rm --no-TTY --interactive=false migrate < /dev/null
    echo "Starting the services"
    "${compose[@]}" up --detach --wait --wait-timeout 300 --no-build --remove-orphans
    ln -sfn "$release" "$root/current"
    # Newest first by modification time: a redeployed release counts as new.
    touch "$release"

    # Keep the newest releases and their images, so a rollback needs no build.
    mapfile -t kept < <(find "$root/releases" -mindepth 1 -maxdepth 1 -type d -name '[0-9a-f]*' -printf '%T@ %f\n' \
      | sort -rn | head -n "$keep_releases" | cut -d' ' -f2)
    find "$root/releases" -mindepth 1 -maxdepth 1 -type d -name '[0-9a-f]*' -printf '%T@ %p\n' \
      | sort -rn | tail -n +"$((keep_releases + 1))" | cut -d' ' -f2- | xargs -r rm -rf
    docker image ls --format '{{.Repository}}:{{.Tag}}' --filter "reference=$app:*" --filter "reference=$app-migrate:*" \
      | while read -r image; do
          tag="${image##*:}"
          if [[ ! " ${kept[*]} " == *" $tag "* ]]; then
            docker image rm "$image" > /dev/null || true
          fi
        done
    docker image prune --force > /dev/null
    echo "Deployed $sha"
    ;;

  *)
    usage
    ;;
esac
