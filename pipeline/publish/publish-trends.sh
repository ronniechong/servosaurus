#!/usr/bin/env bash
# Publish the built trends/ tree to the orphan `data` branch (docs/pipeline-contract.md §9).
# Same read-modify-write + force-with-lease pattern as publish.sh, scoped to trends/.
#
# Usage: pipeline/publish/publish-trends.sh
# Run from the repo root, after trends.sh produced work/site/trends/.
#
# Environment:
#   PUBLISH_REMOTE  remote name or URL/path to publish to (default: origin)
#   PUBLISH_NOW     UTC timestamp YYYY-MM-DDTHH:MM:SSZ to use as "now" (default: current time)
#
# Exit codes: 0 published; 1 missing/invalid inputs or git failure; 2 bad arguments.
set -euo pipefail

die() { echo "publish-trends: $*" >&2; exit "${2:-1}"; }

[[ $# -eq 0 ]] || die "usage: publish-trends.sh (no arguments)" 2

remote=${PUBLISH_REMOTE:-origin}
now=${PUBLISH_NOW:-$(date -u +%Y-%m-%dT%H:%M:%SZ)}
[[ $now =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]] \
  || die "PUBLISH_NOW must be YYYY-MM-DDTHH:MM:SSZ, got '$now'" 2

site=work/site/trends
# Check every input before touching the remote, so a failed run leaves `data` as it was.
for f in meta.json state-fuel-daily.json brand-fuel-weekly.json; do
  [[ -f $site/$f ]] || die "$site/$f not found"
  jq empty "$site/$f" 2>/dev/null || die "$site/$f is not valid JSON"
done
[[ $(compgen -G "$site/stations/shard-*.json" | wc -l) -eq 128 ]] \
  || die "expected 128 $site/stations/shard-*.json files"

git rev-parse --git-dir >/dev/null 2>&1 || die "not inside a git repository"

tmp=$(mktemp -d)
tmp_ref=refs/publish-tmp/trends-$$
cleanup() {
  git update-ref -d "$tmp_ref" 2>/dev/null || true
  rm -rf "$tmp"
}
trap cleanup EXIT

tree_dir=$tmp/tree
mkdir -p "$tree_dir"

# 1. Read the current data branch (empty on first publish).
prev_sha=$(git ls-remote "$remote" refs/heads/data | awk '{print $1}') \
  || die "cannot reach remote '$remote'"
if [[ -n $prev_sha ]]; then
  git fetch -q --no-tags --depth=1 "$remote" "+refs/heads/data:$tmp_ref" \
    || die "failed to fetch data branch from '$remote'"
  git archive "$tmp_ref" | tar -x -m -C "$tree_dir"
fi

# 2. Replace only the trends/ subtree — everything else on data stays untouched.
rm -rf "$tree_dir/trends"
cp -R "$site" "$tree_dir/trends"

# 3. One orphan commit, force-pushed (lease guards against a concurrent writer).
git_dir=$(git rev-parse --absolute-git-dir)
tree=$(cd "$tree_dir" && export GIT_INDEX_FILE=$tmp/index \
  && git --git-dir="$git_dir" --work-tree=. add -A . \
  && git --git-dir="$git_dir" write-tree)

if [[ -z $(git config user.name || true) ]]; then
  export GIT_AUTHOR_NAME=${GIT_AUTHOR_NAME:-github-actions[bot]}
  export GIT_COMMITTER_NAME=${GIT_COMMITTER_NAME:-github-actions[bot]}
fi
if [[ -z $(git config user.email || true) ]]; then
  export GIT_AUTHOR_EMAIL=${GIT_AUTHOR_EMAIL:-41898282+github-actions[bot]@users.noreply.github.com}
  export GIT_COMMITTER_EMAIL=${GIT_COMMITTER_EMAIL:-41898282+github-actions[bot]@users.noreply.github.com}
fi
commit=$(GIT_AUTHOR_DATE=$now GIT_COMMITTER_DATE=$now \
  git commit-tree "$tree" -m "chore(data): publish trends at $now")

git push -q --force-with-lease="refs/heads/data:$prev_sha" "$remote" "$commit:refs/heads/data" \
  || die "push to '$remote' failed"

echo "publish-trends: trends/ → data @ ${commit:0:12}"
