#!/usr/bin/env bash
# Build trend aggregates from every daily snapshot Parquet (docs/pipeline-contract.md §9).
#
# Usage: pipeline/sql/trends/trends.sh
# Run from the repo root with snapshot Parquets under work/hf/snapshots/.
# Writes work/site/trends/{meta,state-fuel-daily,brand-fuel-weekly}.json and
# work/site/trends/stations/shard-NNN.json (128 files).
#
# Environment:
#   TRENDS_SNAPSHOTS  Parquet glob to read (default: work/hf/snapshots/**/*.parquet)
#   TRENDS_NOW        UTC timestamp YYYY-MM-DDTHH:MM:SSZ for meta.generated_at
#                     (default: current time)
#   TRENDS_OUT        output dir (default: work/site/trends)
#
# Exit codes: 0 written; 1 missing/invalid inputs or SQL check failed; 2 bad arguments.
set -euo pipefail

die() { echo "trends: $*" >&2; exit "${2:-1}"; }

[[ $# -eq 0 ]] || die "usage: trends.sh (no arguments)" 2
sql_dir=$(dirname "$0")
snapshots=${TRENDS_SNAPSHOTS:-work/hf/snapshots/**/*.parquet}
now=${TRENDS_NOW:-$(date -u +%Y-%m-%dT%H:%M:%SZ)}
[[ $now =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]] \
  || die "TRENDS_NOW must be YYYY-MM-DDTHH:MM:SSZ, got '$now'" 2

command -v duckdb >/dev/null || die "duckdb CLI not found on PATH"
# `**` recurses in DuckDB's glob, not bash's — check the static prefix with find.
snap_dir=${snapshots%%\**}
snap_dir=${snap_dir%/}
[[ -n $(find "$snap_dir" -name '*.parquet' -print -quit 2>/dev/null) ]] \
  || die "no snapshot Parquets at $snapshots"

out=${TRENDS_OUT:-work/site/trends}
rm -rf "$out"
mkdir -p "$out/stations"

db=work/trends/trends.duckdb
rm -rf work/trends
mkdir -p work/trends

export TRENDS_SNAPSHOTS=$snapshots TRENDS_NOW=$now
duckdb -bail "$db" -c ".read $sql_dir/init.sql" >&2 || die "trends SQL failed"

emit() { # emit <query.sql> <dest.json>
  duckdb -noheader -list "$db" -c ".read $sql_dir/$1" > "$out/$2" \
    || die "emit $2 failed"
  jq empty "$out/$2" || die "$2 is not valid JSON"
}

emit emit_daily.sql state-fuel-daily.json
emit emit_weekly.sql brand-fuel-weekly.json
emit emit_meta.sql meta.json

for i in $(seq 0 127); do
  TRENDS_SHARD=$i duckdb -noheader -list "$db" -c ".read $sql_dir/emit_shard.sql" \
    > "$(printf '%s/stations/shard-%03d.json' "$out" "$i")" \
    || die "emit shard $i failed"
done

echo "trends: $out ← $snapshots"
