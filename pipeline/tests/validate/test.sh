#!/usr/bin/env bash
# Validate lane test (contract §3/§11). Run from the repo root:
#   bash pipeline/tests/validate/test.sh
# Good day-1/day-2 fixtures must pass; each broken case (generated from
# fixtures/ by make_broken.py) must fail with its expected check name, or
# pass for cases marked PASS.
# Runs in a temp root so a real work/ in the checkout is never touched.
set -euo pipefail

DUCKDB="${DUCKDB:-duckdb}"
REPO="$(pwd)"
CASES="$REPO/pipeline/tests/validate/cases.tsv"
ROOT="$(mktemp -d)"
trap 'rm -rf "$ROOT"' EXIT
ln -s "$REPO/config" "$REPO/pipeline" "$ROOT/"
python3 "$REPO/pipeline/tests/validate/make_broken.py" "$ROOT/broken"
failures=0
ran=0

stage() { # <source> <prices file> [<raw name> <fixture file>]...
    local source="$1" prices="$2"
    shift 2
    rm -rf "$ROOT/work/raw/$source"
    mkdir -p "$ROOT/work/raw/$source"
    cp "$prices" "$ROOT/work/raw/$source/prices.json"
    while [ $# -gt 0 ]; do
        cp "$2" "$ROOT/work/raw/$source/$1"
        shift 2
    done
}

check() { # <label> <source> <expected: PASS or check name>
    local label="$1" source="$2" expected="$3" out status
    ran=$((ran + 1))
    set +e
    out=$(cd "$ROOT" && "$DUCKDB" -bail -c ".read pipeline/sql/validate/$source.sql" 2>&1)
    status=$?
    set -e
    if [ "$expected" = PASS ]; then
        if [ $status -eq 0 ]; then
            echo "ok   $label: passed"
        else
            echo "FAIL $label: expected pass, got exit $status: $out"
            failures=$((failures + 1))
        fi
    elif [ $status -ne 0 ] && grep -q "Error: $expected: " <<<"$out"; then
        echo "ok   $label: failed with $expected"
    else
        echo "FAIL $label: expected '$expected' failure, got exit $status: $out"
        failures=$((failures + 1))
    fi
}

for day in 2026-12-06 2026-12-06T1854Z; do
    stage fuelcheck "$REPO/fixtures/nsw-prices-$day.json" \
        lovs.json "$REPO/fixtures/nsw-lovs-$day.json"
    check "fuelcheck good $day" fuelcheck PASS

    stage servosaver "$REPO/fixtures/vic-prices-$day.json" \
        reference-stations.json "$REPO/fixtures/vic-reference-data-stations-$day.json" \
        reference-types.json "$REPO/fixtures/vic-reference-data-types-$day.json" \
        reference-brands.json "$REPO/fixtures/vic-reference-data-brands-$day.json"
    check "servosaver good $day" servosaver PASS
done

while IFS=$'\t' read -r source fixture expected; do
    case "$source" in ''|'#'*) continue ;; esac
    stage "$source" "$ROOT/broken/$source/$fixture"
    check "$source broken/$fixture" "$source" "$expected"
done <"$CASES"

echo "$((ran - failures))/$ran passed"
[ $failures -eq 0 ]
