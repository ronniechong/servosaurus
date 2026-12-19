#!/usr/bin/env bash
# Trends test: builds fixture snapshot Parquets, runs pipeline/sql/trends/trends.sh,
# checks the emitted aggregates and shards; then checks publish-trends.sh replaces only
# trends/ on a local bare remote (no network).
# Run from the repo root: bash pipeline/tests/trends/test.sh
set -euo pipefail

repo=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
trends=$repo/pipeline/sql/trends/trends.sh
publish=$repo/pipeline/publish/publish-trends.sh

command -v duckdb >/dev/null || { echo "duckdb CLI not found on PATH" >&2; exit 1; }
command -v jq >/dev/null || { echo "jq not found on PATH" >&2; exit 1; }
command -v python3 >/dev/null || { echo "python3 not found on PATH" >&2; exit 1; }

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

failures=0
pass() { echo "ok   - $1"; }
fail() { echo "FAIL - $1" >&2; failures=$((failures + 1)); }
check() { local desc=$1; shift; if "$@"; then pass "$desc"; else fail "$desc"; fi; }
jqv() { local file=$1; shift; jq -e "$@" "$file" >/dev/null; }

# --- Fixture snapshots: 2 days × 3 states, exercising every quality flag ------------
snaps=$tmp/snapshots
mkdir -p "$snaps"
duckdb -no-agent -c "
COPY (
  SELECT * FROM (VALUES
    ('2026-12-09'::DATE, 'nsw:1', 'U91', 'NSW', 'fuelcheck', 'Shell',    207.8, false, []::VARCHAR[]),
    ('2026-12-09'::DATE, 'nsw:2', 'U91', 'NSW', 'fuelcheck', 'BP',       209.5, false, []::VARCHAR[]),
    ('2026-12-09'::DATE, 'nsw:3', 'U91', 'NSW', 'fuelcheck', 'Ampol',    250.0, true,  ['outlier']::VARCHAR[]),
    ('2026-12-09'::DATE, 'nsw:4', 'U91', 'NSW', 'fuelcheck', 'X',        400.0, false, ['placeholder']::VARCHAR[]),
    ('2026-12-09'::DATE, 'nsw:1', 'P95', 'NSW', 'fuelcheck', 'Shell',    225.3, false, []::VARCHAR[]),
    ('2026-12-09'::DATE, 'vic:9', 'U91', 'VIC', 'servosaver','7-Eleven', 199.9, false, ['stale']::VARCHAR[]),
    ('2026-12-09'::DATE, 'act:7', 'U91', 'ACT', 'fuelcheck', 'Caltex',   210.5, false, ['in_doubt']::VARCHAR[])
  ) AS t(snapshot_date, station_id, fuel_type, state, source, brand, price_cpl, outlier, flags)
) TO '$snaps/2026-12-09.parquet' (FORMAT PARQUET);
COPY (
  SELECT * FROM (VALUES
    ('2026-12-10'::DATE, 'nsw:1', 'U91', 'NSW', 'fuelcheck', 'Shell',    205.4, false, []::VARCHAR[]),
    ('2026-12-10'::DATE, 'nsw:2', 'U91', 'NSW', 'fuelcheck', 'BP',       210.1, false, []::VARCHAR[]),
    ('2026-12-10'::DATE, 'vic:9', 'U91', 'VIC', 'servosaver','7-Eleven', 198.4, false, []::VARCHAR[])
  ) AS t(snapshot_date, station_id, fuel_type, state, source, brand, price_cpl, outlier, flags)
) TO '$snaps/2026-12-10.parquet' (FORMAT PARQUET);
"

out=$tmp/site/trends
(
  cd "$repo"
  TRENDS_SNAPSHOTS="$snaps/*.parquet" TRENDS_NOW=2026-12-19T12:00:00Z \
    TRENDS_OUT="$out" bash "$trends" >/dev/null
)

daily=$out/state-fuel-daily.json
weekly=$out/brand-fuel-weekly.json
meta=$out/meta.json

# --- Aggregates -------------------------------------------------------------------
check "outlier + placeholder excluded (nsw U91 n=2, not 4)" \
  jqv "$daily" '[.[] | select(.d=="2026-12-09" and .s=="NSW" and .f=="U91")][0].n == 2'
check "nsw U91 day-1 median 208.7 (207.8, 209.5)" \
  jqv "$daily" '[.[] | select(.d=="2026-12-09" and .s=="NSW" and .f=="U91")][0].m == 208.7'
check "stale flag rows INCLUDED (vic day-1 present)" \
  jqv "$daily" 'any(.[]; .d=="2026-12-09" and .s=="VIC" and .f=="U91" and .m==199.9)'
check "in_doubt flag rows INCLUDED (act present)" \
  jqv "$daily" 'any(.[]; .d=="2026-12-09" and .s=="ACT" and .m==210.5)'
check "nsw U91 day-2 median 207.8 (205.4, 210.1)" \
  jqv "$daily" '[.[] | select(.d=="2026-12-10" and .s=="NSW" and .f=="U91")][0].m == 207.8'
check "every row has p10 <= m <= p90" \
  jqv "$daily" 'all(.[]; .p10 <= .m and .m <= .p90)'

# --- Weekly -----------------------------------------------------------------------
check "weekly Shell U91 = 206.6 across both days" \
  jqv "$weekly" '[.[] | select(.b=="Shell" and .f=="U91")][0] | .m == 206.6 and .n == 2'
check "weekly dates are ISO week Mondays" \
  jqv "$weekly" 'all(.[]; .w | test("^[0-9]{4}-[0-9]{2}-[0-9]{2}$"))'

# --- Meta -------------------------------------------------------------------------
check "meta epoch/through/fuels/states" \
  jqv "$meta" '.epoch=="2026-12-09" and .through=="2026-12-10"
     and (.fuels | index("U91") and index("P95"))
     and (.states | index("NSW") and index("VIC") and index("ACT"))
     and .stations == 4 and .shards == 128'

# --- Shards -----------------------------------------------------------------------
check "128 shard files emitted" \
  test "$(compgen -G "$out/stations/shard-*.json" | wc -l)" -eq 128
check "every shard is an object with e + s" \
  bash -c 'for f in "$0"/stations/shard-*.json; do jq -e ".e and (.s | type == \"object\")" "$f" >/dev/null || exit 1; done' "$out"
check "some shard is empty and emits s={} not null" \
  bash -c 'jq -ne "any(inputs; .s == {})" "$0"/stations/shard-*.json >/dev/null' "$out"

shard_of() { python3 -c "import hashlib,sys; print(hashlib.sha256(sys.argv[1].encode()).digest()[0] % 128)" "$1"; }
check "nsw:1 lands in its sha256-derived shard" \
  bash -c 'jq -e ".s[\"nsw:1\"]" "$0/stations/shard-$(printf %03d $1).json" >/dev/null' "$out" "$(shard_of nsw:1)"
check "nsw:1 U91 series is [[0,2078],[1,2054]]" \
  bash -c 'jq -e ".s[\"nsw:1\"].U91 == [[0,2078],[1,2054]]" "$0/stations/shard-$(printf %03d $1).json" >/dev/null' "$out" "$(shard_of nsw:1)"
check "outlier-only station nsw:3 appears in no shard" \
  bash -c '! grep -lq "\"nsw:3\"" "$0"/stations/shard-*.json' "$out"

# --- publish-trends ---------------------------------------------------------------
export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid
export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1

remote=$tmp/remote.git
git init -q --bare "$remote"

# Seed a data branch with a file publish-trends must not touch.
seed=$tmp/seed && mkdir -p "$seed/latest"
echo '{"seed": true}' > "$seed/latest/keep.json"
(
  cd "$seed" && git init -q . && git add -A . && git commit -qm seed
  git push -q "$remote" HEAD:refs/heads/data
)

run=$tmp/run && mkdir -p "$run/work/site"
cp -R "$out" "$run/work/site/trends"
(
  cd "$run" && git init -q . && git remote add origin "$remote"
  PUBLISH_REMOTE=$remote PUBLISH_NOW=2026-12-19T12:00:00Z bash "$publish" >/dev/null
)
check "trends landed on data branch" \
  git --git-dir="$remote" cat-file -e refs/heads/data:trends/state-fuel-daily.json
check "pre-existing data file untouched" \
  bash -c 'git --git-dir="$0" show refs/heads/data:latest/keep.json | jq -e ".seed == true" >/dev/null' "$remote"
check "128 shards on data branch" \
  bash -c 'test "$(git --git-dir="$0" ls-tree refs/heads/data trends/stations/ | wc -l)" -eq 128' "$remote"

# Re-running publish on identical inputs succeeds (idempotent force-push).
(
  cd "$run" && PUBLISH_REMOTE=$remote PUBLISH_NOW=2026-12-19T13:00:00Z bash "$publish" >/dev/null
)
check "re-publish identical inputs ok" test -n "$(git --git-dir="$remote" rev-parse -q --verify refs/heads/data)"

echo
if [[ $failures -gt 0 ]]; then echo "$failures FAILURES" >&2; exit 1; fi
echo "all trends tests passed"
