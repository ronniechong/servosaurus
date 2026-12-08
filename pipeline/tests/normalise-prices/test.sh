#!/usr/bin/env bash
# Normalise-prices test: builds a scratch work/ from the day-2 fixtures, runs the prices step for both
# sources (twice, for determinism) and asserts the contract via checks.sql.
set -euo pipefail

repo=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
here="$repo/pipeline/tests/normalise-prices"
day2=2026-12-06T1854Z

command -v duckdb >/dev/null || { echo "duckdb CLI not found on PATH" >&2; exit 1; }

# Run in a throwaway root so a real work/ in the checkout is never touched.
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
mkdir -p "$root/config"
cp -R "$repo/config/mappings" "$root/config/"
ln -s "$repo/fixtures" "$root/fixtures"
cd "$root"

mkdir -p work/raw/fuelcheck work/raw/servosaver work/norm/fuelcheck work/norm/servosaver \
  work/site/stations work/site/latest

cp "fixtures/nsw-prices-$day2.json" work/raw/fuelcheck/prices.json
cp "fixtures/nsw-lovs-$day2.json" work/raw/fuelcheck/lovs.json
cp "fixtures/vic-prices-$day2.json" work/raw/servosaver/prices.json
cp "fixtures/vic-reference-data-stations-$day2.json" work/raw/servosaver/reference-stations.json
cp "fixtures/vic-reference-data-types-$day2.json" work/raw/servosaver/reference-types.json
cp "fixtures/vic-reference-data-brands-$day2.json" work/raw/servosaver/reference-brands.json

write_manifest() {
  local source=$1; shift
  local endpoints="" sep="" name file bytes
  for name in "$@"; do
    file="$name.json"
    bytes=$(wc -c < "work/raw/$source/$file" | tr -d ' ')
    endpoints+="$sep{\"name\": \"$name\", \"file\": \"$file\", \"status\": 200, \"bytes\": $bytes, \"attempts\": 1, \"fetched_at\": \"2026-12-06T18:54:03Z\"}"
    sep=", "
  done
  printf '{"source": "%s", "fetched_at": "2026-12-06T18:54:00Z", "calls": %d, "endpoints": [%s]}\n' \
    "$source" "$#" "$endpoints" > "work/raw/$source/fetch.json"
}
write_manifest fuelcheck prices lovs
write_manifest servosaver prices reference-stations reference-types reference-brands

for source in fuelcheck servosaver; do
  stations_sql="$repo/pipeline/sql/normalise/${source}_stations.sql"
  [[ -f $stations_sql ]] || stations_sql="$here/stub_${source}_stations.sql"
  echo "stations ($source): $stations_sql"
  duckdb -bail -c ".read $stations_sql"
done

outputs=(
  work/norm/fuelcheck/prices.parquet work/norm/fuelcheck/stats.json
  work/norm/servosaver/prices.parquet work/norm/servosaver/stats.json
  work/site/latest/nsw.json work/site/latest/act.json work/site/latest/vic.json
)

run_prices() {
  duckdb -bail -c ".read $repo/pipeline/sql/normalise/fuelcheck_prices.sql"
  duckdb -bail -c ".read $repo/pipeline/sql/normalise/servosaver_prices.sql"
}

run_prices
first=$(sha256sum "${outputs[@]}")
rm -f "${outputs[@]}"
run_prices
second=$(sha256sum "${outputs[@]}")
if [[ "$first" != "$second" ]]; then
  echo "FAIL determinism: outputs differ between identical runs" >&2
  diff <(echo "$first") <(echo "$second") >&2 || true
  exit 1
fi
echo "ok determinism: identical outputs across two runs"

duckdb -bail -c ".read $here/checks.sql"
echo "PASS normalise-prices"
