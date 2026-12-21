#!/usr/bin/env bash
# Applies the repository's GitHub settings, so a new repository (or a fork
# that becomes its own project) gets the same guard rails. Idempotent: run it
# again after changing .github/rulesets/main.json.
#
#   scripts/github-settings.sh [owner/repo]   (default: this checkout's origin)
#
# Needs the GitHub CLI signed in as an admin of the repository. Rulesets and
# the security features below are free on public repositories; a private one
# needs GitHub Pro, Team or Enterprise.
#
# What it sets:
# - main: no direct pushes, no force pushes, no deletion; changes arrive by
#   pull request, squash-merged, with every conversation resolved, the
#   `CI passed` check green on the up-to-date branch, and no new high or
#   critical CodeQL alert (.github/rulesets/main.json);
# - merging: squash only (the pull request's title and body become the
#   commit), branches deleted after merge, auto-merge and "update branch"
#   available;
# - security: private vulnerability reporting (SECURITY.md), secret scanning
#   with push protection, Dependabot alerts and security updates.
set -euo pipefail

repo=${1:-$(gh repo view --json nameWithOwner --jq .nameWithOwner)}
ruleset_file="$(dirname "$0")/../.github/rulesets/main.json"
ruleset_name=$(jq -r .name "$ruleset_file")

echo "Repository settings for $repo"
gh api --method PATCH "repos/$repo" --silent \
  -F allow_squash_merge=true \
  -F allow_merge_commit=false \
  -F allow_rebase_merge=false \
  -f squash_merge_commit_title=PR_TITLE \
  -f squash_merge_commit_message=PR_BODY \
  -F delete_branch_on_merge=true \
  -F allow_auto_merge=true \
  -F allow_update_branch=true

echo "Security features"
gh api --method PATCH "repos/$repo" --silent --input - <<'JSON'
{
  "security_and_analysis": {
    "secret_scanning": { "status": "enabled" },
    "secret_scanning_push_protection": { "status": "enabled" }
  }
}
JSON
gh api --method PUT "repos/$repo/private-vulnerability-reporting" --silent
gh api --method PUT "repos/$repo/vulnerability-alerts" --silent
gh api --method PUT "repos/$repo/automated-security-fixes" --silent

echo "Ruleset \"$ruleset_name\""
existing=$(gh api "repos/$repo/rulesets" --jq ".[] | select(.name == \"$ruleset_name\") | .id")
if [[ -n $existing ]]; then
  gh api --method PUT "repos/$repo/rulesets/$existing" --silent --input "$ruleset_file"
  echo "Updated ruleset $existing."
else
  gh api --method POST "repos/$repo/rulesets" --silent --input "$ruleset_file"
  echo "Created the ruleset."
fi
