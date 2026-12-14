#!/usr/bin/env bash
# Tests pipeline/publish/publish.sh against a local bare remote (no network).
# Run from the repo root: bash pipeline/tests/publish/test.sh
set -euo pipefail

root=$(pwd)
publish=$root/pipeline/publish/publish.sh
fixtures=$root/fixtures
[[ -x $publish ]] || { echo "run from the repo root" >&2; exit 1; }

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid
export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1

remote=$tmp/remote.git
git init -q --bare "$remote"
export PUBLISH_REMOTE=$remote

failures=0
pass() { echo "ok   - $1"; }
fail() { echo "FAIL - $1" >&2; failures=$((failures + 1)); }
check() { local desc=$1; shift; if "$@"; then pass "$desc"; else fail "$desc"; fi; }

remote_sha() { git --git-dir="$remote" rev-parse -q --verify refs/heads/data || true; }
commit_count() { git --git-dir="$remote" rev-list --count refs/heads/data; }
show() { git --git-dir="$remote" show "refs/heads/data:$1"; }
has_file() { git --git-dir="$remote" cat-file -e "refs/heads/data:$1" 2>/dev/null; }
meta_field() { show "meta/$1.json" | jq -r ".$2"; }

# A fresh pipeline checkout per run: work/ built from fixtures, as normalise would leave it.
new_run() {
  local dir=$tmp/run-$RANDOM$RANDOM
  git init -q "$dir"
  echo "$dir"
}

synth_fuelcheck() {
  local dir=$1 calls=$2 with_act=${3:-yes}
  mkdir -p "$dir/work/raw/fuelcheck" "$dir/work/norm/fuelcheck" "$dir/work/site/latest" "$dir/work/site/stations"
  jq -n --argjson c "$calls" \
    '{source: "fuelcheck", fetched_at: "2026-12-06T18:54:00Z", calls: $c, endpoints: [{name: "prices", file: "prices.json", status: 200, bytes: 1, attempts: 1, fetched_at: "2026-12-06T18:54:03Z"}]}' \
    > "$dir/work/raw/fuelcheck/fetch.json"
  # flag_counts keys deliberately unsorted: meta must emit them in contract order.
  echo '{"station_count": 3, "price_rows": 6, "excluded_ev_rows": 1, "outlier_rows": 0, "flag_counts": {"stale": 2, "outlier": 0, "in_doubt": 1, "placeholder": 0}}' \
    > "$dir/work/norm/fuelcheck/stats.json"
  echo '["Some New Brand"]' > "$dir/work/norm/fuelcheck/unmapped_brands.json"
  jq -c '[.stations[0:3][] | {id: ("nsw:" + .code), name, brand, lon: .location.longitude, lat: .location.latitude}]' \
    "$fixtures/nsw-prices-2026-12-06.json" > "$dir/stations.tmp"
  jq '{type: "FeatureCollection", features: [.[] | {type: "Feature", geometry: {type: "Point", coordinates: [.lon, .lat]},
       properties: {id, name, brand, state: "NSW", suburb: null, postcode: null}}]}' \
    "$dir/stations.tmp" > "$dir/work/site/stations/fuelcheck.geojson"
  jq '{state: "NSW", source: "fuelcheck", fetched_at: "2026-12-06T18:54:00Z",
       stations: [.[] | {station_id: .id, name, brand, lat, lon, extras: {}, prices: []}]}' \
    "$dir/stations.tmp" > "$dir/work/site/latest/nsw.json"
  if [[ $with_act == yes ]]; then
    echo '{"state": "ACT", "source": "fuelcheck", "fetched_at": "2026-12-06T18:54:00Z", "stations": []}' \
      > "$dir/work/site/latest/act.json"
  fi
  rm "$dir/stations.tmp"
}

synth_servosaver() {
  local dir=$1 calls=$2
  mkdir -p "$dir/work/raw/servosaver" "$dir/work/norm/servosaver" "$dir/work/site/latest" "$dir/work/site/stations"
  jq -n --argjson c "$calls" '{source: "servosaver", fetched_at: "2026-12-06T23:00:00Z", calls: $c, endpoints: []}' \
    > "$dir/work/raw/servosaver/fetch.json"
  echo '{"station_count": 2, "price_rows": 5, "excluded_ev_rows": 0, "outlier_rows": 1, "flag_counts": {"in_doubt": 0, "outlier": 1, "placeholder": 1, "stale": 0}}' \
    > "$dir/work/norm/servosaver/stats.json"
  echo '[]' > "$dir/work/norm/servosaver/unmapped_brands.json"
  jq -c '[.fuelPriceDetails[0:2][] | .fuelStation | {id: ("vic:" + .id), name, lon: .location.longitude, lat: .location.latitude}]' \
    "$fixtures/vic-prices-2026-12-06.json" > "$dir/stations.tmp"
  jq '{type: "FeatureCollection", features: [.[] | {type: "Feature", geometry: {type: "Point", coordinates: [.lon, .lat]},
       properties: {id, name, brand: null, state: "VIC", suburb: null, postcode: null}}]}' \
    "$dir/stations.tmp" > "$dir/work/site/stations/servosaver.geojson"
  jq '{state: "VIC", source: "servosaver", fetched_at: "2026-12-06T23:00:00Z",
       stations: [.[] | {station_id: .id, name, brand: null, lat, lon, extras: {}, prices: []}]}' \
    "$dir/stations.tmp" > "$dir/work/site/latest/vic.json"
  rm "$dir/stations.tmp"
}


# --- missing work/site before any publish: non-zero, remote untouched
dir=$(new_run)
check "missing work/site exits non-zero" bash -c "cd '$dir' && ! '$publish' fuelcheck 2>/dev/null"
check "missing work/site leaves remote without data branch" test -z "$(remote_sha)"

# --- bad arguments
check "unknown source exits 2" bash -c "cd '$dir' && '$publish' tas 2>/dev/null; test \$? -eq 2"
check "bad PUBLISH_NOW exits 2" bash -c "cd '$dir' && PUBLISH_NOW=yesterday '$publish' fuelcheck 2>/dev/null; test \$? -eq 2"

# --- first publish (fuelcheck) creates data
dir=$(new_run); synth_fuelcheck "$dir" 3
(cd "$dir" && PUBLISH_NOW=2026-12-08T01:05:00Z "$publish" fuelcheck >/dev/null)
check "first publish creates data branch" test -n "$(remote_sha)"
check "first publish: exactly one commit" test "$(commit_count)" -eq 1
for f in latest/nsw.json latest/act.json stations/fuelcheck.geojson meta/fuelcheck.json stations.geojson meta.json NOTICE; do
  check "first publish writes $f" has_file "$f"
done
check "latest/nsw.json copied byte-for-byte" cmp -s <(show latest/nsw.json) "$dir/work/site/latest/nsw.json"
check "meta/fuelcheck.json also written to work/site/meta" cmp -s <(show meta/fuelcheck.json) "$dir/work/site/meta/fuelcheck.json"
check "calls_this_run from fetch.json" test "$(meta_field fuelcheck calls_this_run)" = 3
check "calls_month_to_date starts at this run's calls" test "$(meta_field fuelcheck calls_month_to_date)" = 3
check "calls_month_estimate = 3 / 8 days * 31" test "$(meta_field fuelcheck calls_month_estimate)" = 12
check "meta stats + unmapped brands carried" test "$(show meta/fuelcheck.json | jq -c '[.status, .last_attempt_at, .last_success_at, .station_count, .price_rows, .excluded_ev_rows, .outlier_rows, .flag_counts, .unmapped_brands]')" \
  = '["ok","2026-12-08T01:05:00Z","2026-12-08T01:05:00Z",3,6,1,0,{"in_doubt":1,"outlier":0,"placeholder":0,"stale":2},["Some New Brand"]]'
check "meta flag_counts keys in contract order" test "$(show meta/fuelcheck.json | jq -c '.flag_counts | keys_unsorted')" \
  = '["in_doubt","outlier","placeholder","stale"]'
check "meta key order matches contract" test "$(show meta/fuelcheck.json | jq -c 'keys_unsorted')" \
  = '["last_attempt_at","last_success_at","status","calls_this_run","calls_month_to_date","calls_month_estimate","station_count","price_rows","excluded_ev_rows","outlier_rows","flag_counts","unmapped_brands"]'
check "meta.json has generated_at + fuelcheck" test "$(show meta.json | jq -c '[.generated_at, (.sources | keys)]')" = '["2026-12-08T01:05:00Z",["fuelcheck"]]'
check "meta.json licences has fuelcheck CC BY-SA" test "$(show meta.json | jq -c '.licences.fuelcheck.licence')" = '"CC BY-SA"'
check "meta.json licences keyed by published sources only" test "$(show meta.json | jq -c '.licences | keys')" = '["fuelcheck"]'
check "stations.geojson has fuelcheck features" test "$(show stations.geojson | jq '.features | length')" -eq 3
fc_nsw_before=$(show latest/nsw.json)
fc_geo_before=$(show stations/fuelcheck.geojson)
fc_meta_before=$(show meta/fuelcheck.json)

# --- publishing source B keeps source A's files
dir=$(new_run); synth_servosaver "$dir" 1
(cd "$dir" && PUBLISH_NOW=2026-12-08T23:02:00Z "$publish" servosaver >/dev/null)
check "second source: exactly one commit" test "$(commit_count)" -eq 1
check "servosaver latest/vic.json written" has_file latest/vic.json
check "fuelcheck latest/nsw.json untouched" test "$(show latest/nsw.json)" = "$fc_nsw_before"
check "fuelcheck latest/act.json kept" has_file latest/act.json
check "fuelcheck stations geojson untouched" test "$(show stations/fuelcheck.geojson)" = "$fc_geo_before"
check "fuelcheck meta untouched" test "$(show meta/fuelcheck.json)" = "$fc_meta_before"
check "stations.geojson merges both sources, sorted by id" test "$(show stations.geojson | jq -c '[.features | length, (map(.properties.id) == (map(.properties.id) | sort)), (map(.properties.state) | unique)]')" = '[5,true,["NSW","VIC"]]'
check "meta.json has both sources" test "$(show meta.json | jq -c '[.generated_at, (.sources | keys)]')" = '["2026-12-08T23:02:00Z",["fuelcheck","servosaver"]]'
check "meta.json sources match meta/*.json" test "$(show meta.json | jq -c '.sources.fuelcheck')" = "$(echo "$fc_meta_before" | jq -c .)"
check "meta.json licences has both sources" test "$(show meta.json | jq -c '[.licences.fuelcheck.licence, .licences.servosaver.licence]')" = '["CC BY-SA","CC BY 4.0"]'

# --- same-month carry-over (fuelcheck again, 2 calls, no ACT this run)
vic_before=$(show latest/vic.json)
dir=$(new_run); synth_fuelcheck "$dir" 2 no
(cd "$dir" && PUBLISH_NOW=2026-12-31T07:00:00Z "$publish" fuelcheck >/dev/null)
check "re-publish: exactly one commit" test "$(commit_count)" -eq 1
check "calls_month_to_date carries over within the month (3 + 2)" test "$(meta_field fuelcheck calls_month_to_date)" = 5
check "calls_month_estimate = 5 / 31 days * 31" test "$(meta_field fuelcheck calls_month_estimate)" = 5
check "servosaver files untouched by fuelcheck publish" test "$(show latest/vic.json)" = "$vic_before"
check "servosaver meta month_to_date unaffected" test "$(meta_field servosaver calls_month_to_date)" = 1
check "state absent from this run is dropped (act.json)" bash -c "! git --git-dir='$remote' cat-file -e refs/heads/data:latest/act.json 2>/dev/null"

# --- new UTC month resets the counter
dir=$(new_run); synth_fuelcheck "$dir" 2
(cd "$dir" && PUBLISH_NOW=2027-01-01T00:30:00Z "$publish" fuelcheck >/dev/null)
check "new month: exactly one commit" test "$(commit_count)" -eq 1
check "calls_month_to_date resets on a new UTC month" test "$(meta_field fuelcheck calls_month_to_date)" = 2
check "calls_month_estimate = 2 / 1 day * 31" test "$(meta_field fuelcheck calls_month_estimate)" = 62

# --- February leap-year estimate
dir=$(new_run); synth_servosaver "$dir" 1
(cd "$dir" && PUBLISH_NOW=2028-02-10T23:00:00Z "$publish" servosaver >/dev/null)
check "leap February estimate = 1 / 10 days * 29" test "$(meta_field servosaver calls_month_estimate)" = 3

# --- missing inputs after data exists: non-zero, remote untouched
sha_before=$(remote_sha)
dir=$(new_run)
check "missing work/site exits non-zero (data exists)" bash -c "cd '$dir' && ! '$publish' servosaver 2>/dev/null"
dir=$(new_run); synth_servosaver "$dir" 1; rm "$dir/work/norm/servosaver/stats.json"
check "missing stats.json exits non-zero" bash -c "cd '$dir' && ! '$publish' servosaver 2>/dev/null"
dir=$(new_run); synth_servosaver "$dir" 1; jq '.source = "fuelcheck"' "$dir/work/site/latest/vic.json" > "$dir/x" && mv "$dir/x" "$dir/work/site/latest/vic.json"
check "latest file from another source exits non-zero" bash -c "cd '$dir' && ! '$publish' servosaver 2>/dev/null"
dir=$(new_run); synth_servosaver "$dir" 1; : > "$dir/work/site/latest/vic.json"
check "empty latest file exits non-zero" bash -c "cd '$dir' && ! '$publish' servosaver 2>/dev/null"
dir=$(new_run); synth_servosaver "$dir" 1; : > "$dir/work/norm/servosaver/stats.json"
check "empty stats.json exits non-zero" bash -c "cd '$dir' && ! '$publish' servosaver 2>/dev/null"
dir=$(new_run); synth_servosaver "$dir" 1; : > "$dir/work/site/stations/servosaver.geojson"
check "empty stations geojson exits non-zero" bash -c "cd '$dir' && ! '$publish' servosaver 2>/dev/null"
dir=$(new_run); synth_servosaver "$dir" 1; jq -c 'del(.flag_counts)' "$dir/work/norm/servosaver/stats.json" > "$dir/x" && mv "$dir/x" "$dir/work/norm/servosaver/stats.json"
check "stats.json without flag_counts exits non-zero" bash -c "cd '$dir' && ! '$publish' servosaver 2>/dev/null"
dir=$(new_run); synth_servosaver "$dir" 1; jq -c 'del(.flag_counts.stale)' "$dir/work/norm/servosaver/stats.json" > "$dir/x" && mv "$dir/x" "$dir/work/norm/servosaver/stats.json"
check "flag_counts missing a flag exits non-zero" bash -c "cd '$dir' && ! '$publish' servosaver 2>/dev/null"
check "failed runs leave remote data untouched" test "$(remote_sha)" = "$sha_before"
check "failed runs leave no temp refs behind" test -z "$(git -C "$dir" for-each-ref refs/publish-tmp)"

if [[ $failures -gt 0 ]]; then
  echo "$failures check(s) failed" >&2
  exit 1
fi
echo "all publish checks passed"
