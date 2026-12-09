#!/usr/bin/env bash
# Snapshot test: builds latest/*.json from the day-2 fixtures with the normalise SQL, places them
# where the data branch is checked out (work/data/), and checks pipeline/sql/snapshot/snapshot.sh.
# Run from the repo root: bash pipeline/tests/snapshot/test.sh
set -euo pipefail

repo=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
snapshot=$repo/pipeline/sql/snapshot/snapshot.sh
day2=2026-12-06T1854Z

command -v duckdb >/dev/null || { echo "duckdb CLI not found on PATH" >&2; exit 1; }
command -v jq >/dev/null || { echo "jq not found on PATH" >&2; exit 1; }

# Throwaway roots so a real work/ in the checkout is never touched.
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

failures=0
pass() { echo "ok   - $1"; }
fail() { echo "FAIL - $1" >&2; failures=$((failures + 1)); }
check() { local desc=$1; shift; if "$@"; then pass "$desc"; else fail "$desc"; fi; }
q() { duckdb -noheader -list -c "$1"; }

# --- Build latest/*.json with the real normalise steps -------------------------------------
build=$tmp/build
mkdir -p "$build/config"
cp -R "$repo/config/mappings" "$build/config/"
ln -s "$repo/fixtures" "$build/fixtures"
(
  cd "$build"
  mkdir -p work/raw/fuelcheck work/raw/servosaver
  cp "fixtures/nsw-prices-$day2.json" work/raw/fuelcheck/prices.json
  cp "fixtures/nsw-lovs-$day2.json" work/raw/fuelcheck/lovs.json
  cp "fixtures/vic-prices-$day2.json" work/raw/servosaver/prices.json
  cp "fixtures/vic-reference-data-stations-$day2.json" work/raw/servosaver/reference-stations.json
  cp "fixtures/vic-reference-data-types-$day2.json" work/raw/servosaver/reference-types.json
  cp "fixtures/vic-reference-data-brands-$day2.json" work/raw/servosaver/reference-brands.json
  for source in fuelcheck servosaver; do
    echo '{"source": "'"$source"'", "fetched_at": "2026-12-06T18:54:00Z", "calls": 1, "endpoints": []}' \
      > "work/raw/$source/fetch.json"
    mkdir -p "work/norm/$source" work/site/stations work/site/latest
    duckdb -bail -c ".read $repo/pipeline/sql/normalise/${source}_stations.sql"
    duckdb -bail -c ".read $repo/pipeline/sql/normalise/${source}_prices.sql"
  done
)
latest=$build/work/site/latest
for st in nsw act vic; do
  [[ -s $latest/$st.json ]] || { echo "normalise did not write latest/$st.json" >&2; exit 1; }
done

# new_root <latest dir>: a fresh run directory with the data branch's latest/ at work/data/latest.
new_root() {
  local dir
  dir=$(mktemp -d "$tmp/run-XXXXXX")
  mkdir -p "$dir/work/data"
  cp -R "$1" "$dir/work/data/latest"
  echo "$dir"
}

# run_snapshot <root> <now>: prints the dated path; returns snapshot.sh's exit code.
run_snapshot() { (cd "$1" && SNAPSHOT_NOW=$2 "$snapshot" 2>"$1/stderr.log"); }

# --- Full fixture run ----------------------------------------------------------------------
root=$(new_root "$latest")
rel=$(run_snapshot "$root" 2026-12-07T01:30:00Z)
check "dated path for midday Sydney run" test "$rel" = "snapshots/year=2026/month=12/2026-12-07.parquet"
pq=$root/work/snapshot/$rel
# hive_partitioning off: the dated path's year=/month= dirs are not columns of the file.
src="read_parquet('$pq', hive_partitioning = false)"
check "parquet written at dated path" test -s "$pq"
check "exactly one file in work/snapshot" test "$(find "$root/work/snapshot" -type f | wc -l)" -eq 1

expected_rows=$(cat "$latest"/*.json | jq -s '[.[].stations[].prices | length] | add')
check "one row per published price ($expected_rows)" \
  test "$(q "SELECT count(*) FROM $src")" -eq "$expected_rows"
check "no duplicates on (snapshot_date, station_id, fuel_type)" \
  test "$(q "SELECT count(*) FROM (SELECT DISTINCT snapshot_date, station_id, fuel_type FROM $src)")" -eq "$expected_rows"
check "rows sorted by (snapshot_date, station_id, fuel_type)" \
  test "$(q "SELECT count(*) FROM (SELECT row_number() OVER () AS file_pos, row_number() OVER (ORDER BY snapshot_date, station_id, fuel_type) AS key_pos FROM $src) WHERE file_pos <> key_pos")" -eq 0
check "snapshot_date is the Sydney date on every row" \
  test "$(q "SELECT string_agg(DISTINCT snapshot_date::VARCHAR, ',') FROM $src")" = "2026-12-07"
check "all three states present" \
  test "$(q "SELECT string_agg(DISTINCT state, ',' ORDER BY state) FROM $src")" = "ACT,NSW,VIC"

schema=$(q "SELECT string_agg(column_name || ':' || column_type, ',') FROM (DESCRIBE SELECT * FROM $src)")
check "schema" test "$schema" = \
  "snapshot_date:DATE,station_id:VARCHAR,fuel_type:VARCHAR,state:VARCHAR,source:VARCHAR,fetched_at:TIMESTAMP,brand:VARCHAR,price_cpl:DECIMAL(6,1),price_updated_at:TIMESTAMP,outlier:BOOLEAN,flags:VARCHAR[],price_extras:VARCHAR"

# Every published price row survives unchanged (key, price, timestamp, outlier, flags, extras).
jq -r '. as $f | .stations[] | . as $s | .prices[] |
  [$f.state, $s.station_id, .fuel_type, (.price_cpl // "" | tostring | if . == "" or test("[.]") then . else . + ".0" end), .price_updated_at, (.outlier | tostring), (.flags | join(",")), (.extras | tojson)] | @tsv' \
  "$latest"/*.json | LC_ALL=C sort > "$tmp/expected.tsv"
duckdb -noheader -csv -separator $'\t' -c "SELECT state, station_id, fuel_type, coalesce(price_cpl::VARCHAR, ''),
    strftime(price_updated_at, '%Y-%m-%dT%H:%M:%SZ'), outlier::VARCHAR, array_to_string(flags, ','), price_extras FROM $src" \
  | tr -d '"' | LC_ALL=C sort > "$tmp/actual.tsv"
tr -d '"' < "$tmp/expected.tsv" > "$tmp/expected-unquoted.tsv"
check "price fields match latest/*.json as published" cmp -s "$tmp/expected-unquoted.tsv" "$tmp/actual.tsv"
check "outlier carried as published (count)" test \
  "$(q "SELECT count(*) FROM $src WHERE outlier")" -eq \
  "$(cat "$latest"/*.json | jq -s '[.[].stations[].prices[] | select(.outlier)] | length')"
check "flags carried as published (stale count)" test \
  "$(q "SELECT count(*) FROM $src WHERE list_contains(flags, 'stale')")" -eq \
  "$(cat "$latest"/*.json | jq -s '[.[].stations[].prices[] | select(.flags | index("stale"))] | length')"
check "fetched_at carried from latest/*.json" \
  test "$(q "SELECT string_agg(DISTINCT strftime(fetched_at, '%Y-%m-%dT%H:%M:%SZ'), ',') FROM $src")" = "2026-12-06T18:54:00Z"

# --- Identical input re-run → byte-identical file, no duplicate rows -----------------------
first=$(sha256sum < "$pq")
rel2=$(run_snapshot "$root" 2026-12-07T01:45:00Z)
check "re-run writes the same dated path" test "$rel2" = "$rel"
check "re-run is byte-identical" test "$(sha256sum < "$pq")" = "$first"
check "re-run leaves one file, no duplicate rows" test \
  "$(find "$root/work/snapshot" -type f | wc -l):$(q "SELECT count(*) FROM $src")" = "1:$expected_rows"
root2=$(new_root "$latest")
run_snapshot "$root2" 2026-12-07T01:30:00Z >/dev/null
check "fresh checkout, identical input → byte-identical file" test "$(sha256sum < "$root2/work/snapshot/$rel")" = "$first"

# --- snapshot_date is the Australia/Sydney date around UTC midnight ------------------------
small=$tmp/small
mkdir -p "$small"
jq -c '.stations |= .[0:2]' "$latest/nsw.json" > "$small/nsw.json"
date_case() {
  local now=$1 want=$2 got path
  local r
  r=$(new_root "$small")
  got=$(run_snapshot "$r" "$now")
  path="snapshots/year=${want:0:4}/month=${want:5:2}/$want.parquet"
  check "$now → $want" test "$got:$(q "SELECT string_agg(DISTINCT snapshot_date::VARCHAR, ',') FROM read_parquet('$r/work/snapshot/$got', hive_partitioning = false)")" = "$path:$want"
}
date_case 2026-12-07T00:00:00Z 2026-12-07  # UTC midnight = 11:00 AEDT, same date
date_case 2026-12-06T23:59:59Z 2026-12-07  # UTC previous day, already the next day in Sydney
date_case 2026-12-07T12:59:59Z 2026-12-07  # 23:59:59 AEDT
date_case 2026-12-07T13:00:00Z 2026-12-08  # Sydney midnight (AEDT, UTC+11)
date_case 2026-06-30T13:59:59Z 2026-06-30  # 23:59:59 AEST
date_case 2026-06-30T14:00:00Z 2026-07-01  # Sydney midnight (AEST, UTC+10), month rolls over
date_case 2026-12-31T13:00:00Z 2027-01-01  # year rolls over in Sydney before UTC

# --- latest/*.json published before flags existed: snapshot still builds, flags NULL (unknown)
preflags=$tmp/preflags
mkdir -p "$preflags"
jq -c '.stations |= .[0:2] | .stations[].prices[] |= del(.flags)' "$latest/nsw.json" > "$preflags/nsw.json"
r=$(new_root "$preflags")
got=$(run_snapshot "$r" 2026-12-07T01:30:00Z)
check "pre-flags latest → flags NULL on every row" test \
  "$(q "SELECT count(*) FILTER (flags IS NOT NULL) || ':' || (count(*) > 0) FROM read_parquet('$r/work/snapshot/$got', hive_partitioning = false)")" = "0:true"

# --- Failure cases: non-zero exit, nothing written -----------------------------------------
expect_fail() {
  local desc=$1 r=$2 now=$3 want_code=${4:-1} code=0
  run_snapshot "$r" "$now" >/dev/null || code=$?
  check "$desc (exit $want_code)" test "$code" -eq "$want_code"
  check "$desc writes no parquet" test -z "$(find "$r/work/snapshot" -name '*.parquet' 2>/dev/null)"
}

dup=$tmp/dup
mkdir -p "$dup"
jq -c '.stations[0].prices += [.stations[0].prices[0]] | .stations |= .[0:2]' "$latest/nsw.json" > "$dup/nsw.json"
r=$(new_root "$dup")
expect_fail "duplicate (station_id, fuel_type) in input" "$r" 2026-12-07T01:30:00Z
check "duplicate error names the key" grep -q 'duplicate_key' "$r/stderr.log"

empty=$tmp/empty
mkdir -p "$empty"
echo '{"state": "ACT", "source": "fuelcheck", "fetched_at": "2026-12-06T18:54:00Z", "stations": []}' > "$empty/act.json"
expect_fail "no price rows" "$(new_root "$empty")" 2026-12-07T01:30:00Z

r=$(mktemp -d "$tmp/run-XXXXXX")
expect_fail "no data branch checkout" "$r" 2026-12-07T01:30:00Z
expect_fail "malformed SNAPSHOT_NOW" "$(new_root "$small")" 2026-12-07 2

if [[ $failures -gt 0 ]]; then
  echo "FAIL snapshot: $failures check(s) failed" >&2
  exit 1
fi
echo "PASS snapshot"
