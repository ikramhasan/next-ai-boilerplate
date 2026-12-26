#!/usr/bin/env bash
#
# ci-already-passed.sh <commit>
#
# Prints "true" when CI already passed on exactly this commit's files, on the
# pull request it was merged from; else "false" and the reason on stderr. CI
# runs it on a push to main (.github/workflows/ci.yml, "reuse"). Needs `gh`
# with read access, GITHUB_REPOSITORY, and the commit and its parent checked
# out.
#
# A squash merge of a branch that is up to date with main (the ruleset
# requires it) makes a commit with the very tree the pull request tested. All
# of this must hold, and anything unclear, a failed request included, is a
# "false": the checks then run again.
#
#  - The commit is the merge of a pull request into main.
#  - Its tree is the tree of the pull request's last commit.
#  - That last commit contains the main it was merged onto, so what the pull
#    request's run tested (its merge with main) was that same tree.
#  - GitHub Actions reported "CI passed" as successful on that last commit.
#  - It leaves the dependencies and the image's recipe alone. Those runs fill
#    the caches that pull requests can only read from main.
set -euo pipefail

commit=${1:?usage: ci-already-passed.sh <commit>}
# GitHub Actions, the app the ruleset accepts the check from.
actions_app=15368

no() {
  echo "Not reused: $1" >&2
  echo false
  exit 0
}

if ! git diff --quiet "$commit^" "$commit" -- \
  package.json pnpm-lock.yaml pnpm-workspace.yaml patches .node-version Dockerfile; then
  no "dependencies or the image's recipe changed (or no parent commit)."
fi

pull=$(gh api "repos/$GITHUB_REPOSITORY/commits/$commit/pulls" --jq \
  "[.[] | select(.merge_commit_sha == \"$commit\" and .base.ref == \"main\" and .merged_at != null)]
   | if length == 1 then \"\(.[0].number) \(.[0].head.sha)\" else \"\" end") \
  || no "could not look up the pull request."
[ -n "$pull" ] || no "not the merge of one pull request."
number=${pull% *}
head=${pull#* }

tree=$(git rev-parse "$commit^{tree}")
head_tree=$(gh api "repos/$GITHUB_REPOSITORY/git/commits/$head" --jq .tree.sha) \
  || no "could not read #$number's last commit."
[ "$tree" = "$head_tree" ] || no "its files differ from #$number's last commit."

behind=$(gh api "repos/$GITHUB_REPOSITORY/compare/$(git rev-parse "$commit^")...$head" --jq .behind_by) \
  || no "could not compare #$number with main."
[ "$behind" = 0 ] || no "#$number was behind main when it was merged."

passed=$(gh api "repos/$GITHUB_REPOSITORY/commits/$head/check-runs?check_name=CI%20passed&filter=latest" --jq \
  "[.check_runs[] | select(.app.id == $actions_app)] | length > 0 and all(.conclusion == \"success\")") \
  || no "could not read #$number's checks."
[ "$passed" = true ] || no "\"CI passed\" did not succeed on #$number."

echo "The same files passed CI on #$number ($head)." >&2
echo true
