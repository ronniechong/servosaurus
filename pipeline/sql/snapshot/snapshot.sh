#!/usr/bin/env bash
# Build the daily snapshot Parquet (docs/pipeline-contract.md §7).
#
# Usage: pipeline/sql/snapshot/snapshot.sh
# Run from the repo root with the data branch checked out at work/data/.
# Writes work/snapshot/snapshots/year=YYYY/month=MM/YYYY-MM-DD.parquet and prints that path
# relative to work/snapshot/ (the same path is used in the dataset).
#
# Environment:
#   SNAPSHOT_NOW  UTC timestamp YYYY-MM-DDTHH:MM:SSZ to use as "now" (default: current time)
#
# Exit codes: 0 written; 1 missing/invalid inputs or SQL check failed; 2 bad arguments.
set -euo pipefail

die() { echo "snapshot: $*" >&2; exit "${2:-1}"; }

[[ $# -eq 0 ]] || die "usage: snapshot.sh (no arguments)" 2
sql=$(dirname "$0")/snapshot.sql
now=${SNAPSHOT_NOW:-$(date -u +%Y-%m-%dT%H:%M:%SZ)}
[[ $now =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]] \
  || die "SNAPSHOT_NOW must be YYYY-MM-DDTHH:MM:SSZ, got '$now'" 2

command -v duckdb >/dev/null || die "duckdb CLI not found on PATH"
compgen -G 'work/data/latest/*.json' >/dev/null || die "no work/data/latest/*.json (check out the data branch at work/data)"

out=work/snapshot
rm -rf "$out"
mkdir -p "$out"

SNAPSHOT_NOW=$now duckdb -bail -c ".read $sql" >&2 || die "snapshot SQL failed"

day=$(duckdb -noheader -list -c "SELECT DISTINCT snapshot_date FROM read_parquet('$out/snapshot.parquet')")
[[ $day =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || die "unexpected snapshot_date '$day'"

rel=snapshots/year=${day:0:4}/month=${day:5:2}/$day.parquet
mkdir -p "$(dirname "$out/$rel")"
mv "$out/snapshot.parquet" "$out/$rel"
echo "$rel"
