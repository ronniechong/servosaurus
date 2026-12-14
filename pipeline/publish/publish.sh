#!/usr/bin/env bash
# Publish this run's site files to the orphan `data` branch (docs/pipeline-contract.md §6).
#
# Usage: pipeline/publish/publish.sh <fuelcheck|servosaver>
# Run from the repo root, after validate + normalise succeeded.
#
# Environment:
#   PUBLISH_REMOTE  remote name or URL/path to publish to (default: origin)
#   PUBLISH_NOW     UTC timestamp YYYY-MM-DDTHH:MM:SSZ to use as "now" (default: current time)
#
# Exit codes: 0 published; 1 missing/invalid inputs or git failure; 2 bad arguments.
set -euo pipefail

die() { echo "publish: $*" >&2; exit "${2:-1}"; }

# jq -e on an empty file exits 0 under jq 1.6, so require exactly one JSON document.
json_check() {
  local file=$1 filter=$2; shift 2
  jq -e -s "$@" "length == 1 and (.[0] | $filter)" "$file" >/dev/null 2>&1
}

[[ $# -eq 1 ]] || die "usage: publish.sh <fuelcheck|servosaver>" 2
source_name=$1
case "$source_name" in
  fuelcheck) states=(nsw act) ;;
  servosaver) states=(vic) ;;
  *) die "unknown source '$source_name' (expected fuelcheck or servosaver)" 2 ;;
esac

remote=${PUBLISH_REMOTE:-origin}
now=${PUBLISH_NOW:-$(date -u +%Y-%m-%dT%H:%M:%SZ)}
[[ $now =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]] \
  || die "PUBLISH_NOW must be YYYY-MM-DDTHH:MM:SSZ, got '$now'" 2

site=work/site
fetch_manifest=work/raw/$source_name/fetch.json
stats=work/norm/$source_name/stats.json
unmapped=work/norm/$source_name/unmapped_brands.json

# Check every input before touching the remote, so a failed run leaves `data` as it was.
[[ -d $site ]] || die "$site not found — nothing to publish"
[[ -f $site/stations/$source_name.geojson ]] || die "$site/stations/$source_name.geojson not found"
for f in "$fetch_manifest" "$stats" "$unmapped"; do
  [[ -f $f ]] || die "$f not found"
done
# shellcheck disable=SC2016  # $s is a jq variable
json_check "$fetch_manifest" '.source == $s and (.calls | type == "number")' --arg s "$source_name" \
  || die "$fetch_manifest: missing calls or source is not '$source_name'"
json_check "$stats" '([.station_count, .price_rows, .excluded_ev_rows, .outlier_rows] | all(type == "number"))
    and (.flag_counts | type == "object" and keys == ["in_doubt", "outlier", "placeholder", "stale"]
         and ([.[]] | all(type == "number")))' \
  || die "$stats: missing station_count/price_rows/excluded_ev_rows/outlier_rows/flag_counts"
json_check "$unmapped" 'type == "array"' || die "$unmapped: not a JSON array"
json_check "$site/stations/$source_name.geojson" '.type == "FeatureCollection" and (.features | type == "array")' \
  || die "$site/stations/$source_name.geojson: not a FeatureCollection"

latest_files=()
for st in "${states[@]}"; do
  f=$site/latest/$st.json
  [[ -f $f ]] || continue
  # shellcheck disable=SC2016
  json_check "$f" '.source == $s and (.stations | type == "array")' --arg s "$source_name" \
    || die "$f: not a single JSON object with source '$source_name' and a stations array"
  latest_files+=("$f")
done
[[ ${#latest_files[@]} -gt 0 ]] || die "no $site/latest/{$(IFS=,; echo "${states[*]}")}.json for $source_name"

git rev-parse --git-dir >/dev/null 2>&1 || die "not inside a git repository"

tmp=$(mktemp -d)
tmp_ref=refs/publish-tmp/data-$$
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

prev_meta=$tree_dir/meta/$source_name.json
[[ -f $prev_meta ]] || prev_meta=/dev/null

# 2. Replace only this source's files.
for st in "${states[@]}"; do rm -f "$tree_dir/latest/$st.json"; done
mkdir -p "$tree_dir/latest" "$tree_dir/stations" "$tree_dir/meta"
cp "${latest_files[@]}" "$tree_dir/latest/"
cp "$site/stations/$source_name.geojson" "$tree_dir/stations/"

jq -n \
  --arg now "$now" \
  --slurpfile fetch "$fetch_manifest" \
  --slurpfile stats "$stats" \
  --slurpfile unmapped "$unmapped" \
  --slurpfile prev <(cat "$prev_meta") \
  '
  def days_in_month($y; $m):
    if $m == 2 then (if ($y % 4 == 0 and $y % 100 != 0) or $y % 400 == 0 then 29 else 28 end)
    elif [4, 6, 9, 11] | any(. == $m) then 30
    else 31 end;
  ($now[0:4] | tonumber) as $y
  | ($now[5:7] | tonumber) as $m
  | ($now[8:10] | tonumber) as $d
  | $fetch[0].calls as $calls
  | ($prev[0] // {}) as $p
  | (if ($p.last_attempt_at // "")[0:7] == $now[0:7]
     then ($p.calls_month_to_date // 0) + $calls
     else $calls end) as $mtd
  | {
      last_attempt_at: $now,
      last_success_at: $now,
      status: "ok",
      calls_this_run: $calls,
      calls_month_to_date: $mtd,
      calls_month_estimate: ($mtd / $d * days_in_month($y; $m) | round),
      station_count: $stats[0].station_count,
      price_rows: $stats[0].price_rows,
      excluded_ev_rows: $stats[0].excluded_ev_rows,
      outlier_rows: $stats[0].outlier_rows,
      flag_counts: ($stats[0].flag_counts | {in_doubt, outlier, placeholder, stale}),
      unmapped_brands: $unmapped[0]
    }
  ' > "$tmp/meta.json"
mkdir -p "$site/meta"
cp "$tmp/meta.json" "$site/meta/$source_name.json"
cp "$tmp/meta.json" "$tree_dir/meta/$source_name.json"

# 3. Merged stations.geojson from every source's file.
jq -c -s '{type: "FeatureCollection", features: (map(.features) | add | sort_by(.properties.id))}' \
  "$tree_dir"/stations/*.geojson > "$tree_dir/stations.geojson"

# 4. meta.json from every source's meta block, with the licence each source's data carries.
declare -A licence_for=(
  [fuelcheck]='{"licence":"CC BY-SA","attribution":"FuelCheck (NSW Fair Trading), modified","terms":"https://opendata.transport.nsw.gov.au/dataset/fuelcheck"}'
  [servosaver]='{"licence":"CC BY 4.0","attribution":"© State of Victoria accessed via the Victorian Government Service Victoria Platform","terms":"https://service.vic.gov.au/find-services/transport-and-driving/servo-saver/help-centre/servo-saver-public-api/terms-and-acceptable-use-policy"}'
)
for f in "$tree_dir"/meta/*.json; do
  s=$(basename "$f" .json)
  jq -n --arg k "$s" --argjson v "${licence_for[$s]:-null}" '{($k): $v}'
done | jq -s 'add' > "$tmp/licences.json"

for f in "$tree_dir"/meta/*.json; do
  jq --arg k "$(basename "$f" .json)" '{($k): .}' "$f"
done | jq -s --arg now "$now" --slurpfile licences "$tmp/licences.json" \
  '{generated_at: $now, licences: $licences[0], sources: (add | to_entries | sort_by(.key) | from_entries)}' \
  > "$tree_dir/meta.json"

# 5. NOTICE travels with the data — share-alike licences require it on the dataset itself.
cat > "$tree_dir/NOTICE" <<'EOF'
Servosaurus published fuel price data
=====================================

Derived from public fuel-price APIs and modified (fuel codes normalised, fields
filtered, per-price quality flags computed).

NSW/ACT (FuelCheck): © NSW Fair Trading. Licensed Creative Commons Attribution
Share-Alike; this derived dataset is licensed CC BY-SA 4.0.
https://opendata.transport.nsw.gov.au/dataset/fuelcheck

VIC (Servo Saver): © State of Victoria accessed via the Victorian Government
Service Victoria Platform. Licensed CC BY 4.0, subject to the Service Victoria
API Terms and Acceptable Use Policy.
https://service.vic.gov.au/find-services/transport-and-driving/servo-saver/help-centre/servo-saver-public-api/terms-and-acceptable-use-policy

Not affiliated with or endorsed by any government.
EOF

# 6. One orphan commit, force-pushed (lease guards against a concurrent writer).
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
  git commit-tree "$tree" -m "chore(data): publish $source_name at $now")

git push -q --force-with-lease="refs/heads/data:$prev_sha" "$remote" "$commit:refs/heads/data" \
  || die "push to '$remote' failed"

echo "publish: $source_name → data @ ${commit:0:12}"
