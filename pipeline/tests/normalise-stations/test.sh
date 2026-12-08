#!/usr/bin/env bash
# Fixture test for the stations normalise step (contract §4.1, §4.3, §4.4, §5).
# Run from the repo root: bash pipeline/tests/normalise-stations/test.sh
set -euo pipefail

REPO="$(pwd)"
DUCKDB="${DUCKDB:-duckdb}"
SQL_DIR="$REPO/pipeline/sql/normalise"
FIX="$REPO/fixtures"
NSW_PRICES="$FIX/nsw-prices-2026-12-06T1854Z.json"
VIC_PRICES="$FIX/vic-prices-2026-12-06T1854Z.json"
VIC_BRANDS="$FIX/vic-reference-data-brands-2026-12-06T1854Z.json"
FETCHED_AT="2026-12-06T18:54:00Z"

# Brands removed from a copy of brands.csv for the fallback check; their canonical names
# differ from the source names, so the fallback is visible.
NSW_DROP_BRAND="Mobil 1 Carlingford Car Care"
NSW_DROP_EXPECT="Mobil 1 Carlingford Car Care"
VIC_DROP_BRAND="a03Ol00000ZUXbuIAH"
VIC_DROP_EXPECT="AAFCANS"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

failures=0
pass() { echo "ok   - $*"; }
fail() { echo "FAIL - $*"; failures=$((failures + 1)); }
check_eq() { # label expected actual
  if [[ "$2" == "$3" ]]; then pass "$1 ($3)"; else fail "$1: expected '$2', got '$3'"; fi
}
q() { "$DUCKDB" -list -noheader -c "$1"; }

# Builds a run root with its own work/ and config/ and runs both stations steps there.
build_run() { # root [brands.csv]
  local root="$1" brands="${2:-$REPO/config/mappings/brands.csv}"
  mkdir -p "$root/config/mappings" "$root/work/raw/fuelcheck" "$root/work/raw/servosaver"
  cp "$REPO/config/mappings/fuel_types.csv" "$root/config/mappings/"
  cp "$brands" "$root/config/mappings/brands.csv"
  cp "$NSW_PRICES" "$root/work/raw/fuelcheck/prices.json"
  cp "$VIC_PRICES" "$root/work/raw/servosaver/prices.json"
  cp "$VIC_BRANDS" "$root/work/raw/servosaver/reference-brands.json"
  local src
  for src in fuelcheck servosaver; do
    printf '{"source":"%s","fetched_at":"%s","calls":1,"endpoints":[]}\n' \
      "$src" "$FETCHED_AT" > "$root/work/raw/$src/fetch.json"
    (cd "$root" && "$DUCKDB" -bail -c ".read $SQL_DIR/${src}_stations.sql")
  done
}

echo "# run 1"
build_run "$TMP/run1"
cd "$TMP/run1"
FC=work/norm/fuelcheck/stations.parquet
SS=work/norm/servosaver/stations.parquet

echo "# station counts"
check_eq "ACT stations" 69 "$(q "SELECT count(*) FROM '$FC' WHERE state = 'ACT'")"
check_eq "NSW stations" 3223 "$(q "SELECT count(*) FROM '$FC' WHERE state = 'NSW'")"
check_eq "VIC stations" 1762 "$(q "SELECT count(*) FROM '$SS' WHERE state = 'VIC'")"
check_eq "fuelcheck station_id unique" 0 \
  "$(q "SELECT count(*) - count(DISTINCT station_id) FROM '$FC'")"
check_eq "servosaver station_id unique" 0 \
  "$(q "SELECT count(*) - count(DISTINCT station_id) FROM '$SS'")"
check_eq "station_id prefixes" "0" \
  "$(q "SELECT (SELECT count(*) FROM '$FC' WHERE station_id NOT LIKE 'nsw:%')
             + (SELECT count(*) FROM '$SS' WHERE station_id NOT LIKE 'vic:%')")"

echo "# schema"
expected_schema="station_id VARCHAR,source VARCHAR,state VARCHAR,name VARCHAR,address VARCHAR,suburb VARCHAR,postcode VARCHAR,brand VARCHAR,brand_source VARCHAR,brand_mapped BOOLEAN,lat DOUBLE,lon DOUBLE,fetched_at TIMESTAMP,extras JSON"
for f in "$FC" "$SS"; do
  check_eq "$f columns" "$expected_schema" \
    "$(q "SELECT string_agg(column_name || ' ' || column_type, ',') FROM (DESCRIBE FROM '$f')")"
done
check_eq "fetched_at from fetch.json" "2026-12-06 18:54:00,2026-12-06 18:54:00" \
  "$(q "SELECT (SELECT DISTINCT fetched_at FROM '$FC') || ',' || (SELECT DISTINCT fetched_at FROM '$SS')")"
check_eq "fuelcheck extras are {}" 0 "$(q "SELECT count(*) FROM '$FC' WHERE extras::VARCHAR <> '{}'")"
check_eq "servosaver extras keys" "[brand_type, opening_hours, phone]" \
  "$(q "SELECT DISTINCT list_sort(json_keys(extras)) FROM '$SS'")"
check_eq "servosaver brand_type values" "independent,major" \
  "$(q "SELECT string_agg(DISTINCT extras->>'brand_type', ',' ORDER BY extras->>'brand_type') FROM '$SS'")"

echo "# suburb/postcode parse rate"
for f in "$FC" "$SS"; do
  q "SELECT '$f: suburb ' || count(suburb) || '/' || count(*) || ' (' || round(100.0 * count(suburb) / count(*), 1) || '%), '
          || 'postcode ' || count(postcode) || '/' || count(*) || ' (' || round(100.0 * count(postcode) / count(*), 1) || '%)'
     FROM '$f'"
  unparsed="$(q "SELECT count(*) FROM '$f' WHERE suburb IS NULL OR postcode IS NULL")"
  if [[ "$unparsed" != 0 ]]; then
    echo "  unparsed addresses ($unparsed):"
    q "SELECT '    ' || station_id || ' | ' || address
            || ' | suburb=' || coalesce(suburb, 'NULL') || ' postcode=' || coalesce(postcode, 'NULL')
       FROM '$f' WHERE suburb IS NULL OR postcode IS NULL ORDER BY station_id"
  fi
done
check_eq "postcodes are 4 digits" 0 \
  "$(q "SELECT count(*) FROM (FROM '$FC' UNION ALL FROM '$SS') WHERE NOT regexp_matches(postcode, '^\d{4}$')")"
check_eq "no street fragments in suburbs" 0 \
  "$(q "SELECT count(*) FROM (FROM '$FC' UNION ALL FROM '$SS')
        WHERE regexp_matches(suburb, '(?i)\d|\b(?:road|rd|street|hwy|highway|nsw|act|vic)\b')")"
check_eq "ACT postcodes in ACT ranges" 0 \
  "$(q "SELECT count(*) FROM '$FC' WHERE state = 'ACT'
          AND NOT (postcode BETWEEN '2600' AND '2639' OR postcode BETWEEN '2900' AND '2920' OR postcode BETWEEN '0200' AND '0299')")"

echo "# brands (baseline mapping)"
check_eq "fuelcheck unmapped_brands.json" "[]" "$(cat work/norm/fuelcheck/unmapped_brands.json)"
check_eq "servosaver unmapped_brands.json" "[]" "$(cat work/norm/servosaver/unmapped_brands.json)"
check_eq "every station has a brand" 0 \
  "$(q "SELECT count(*) FROM (FROM '$FC' UNION ALL FROM '$SS') WHERE brand IS NULL")"

echo "# geojson"
for src in fuelcheck servosaver; do
  g="work/site/stations/$src.geojson"
  p="work/norm/$src/stations.parquet"
  check_eq "$g is a FeatureCollection of Points" "true" \
    "$(jq '.type == "FeatureCollection"
           and (.features | length > 0)
           and all(.features[]; .type == "Feature"
                   and .geometry.type == "Point"
                   and (.geometry.coordinates | length == 2 and all(.[]; type == "number"))
                   and (.properties | keys == ["brand","id","name","postcode","state","suburb"]))' "$g")"
  check_eq "$g feature count" "$(q "SELECT count(*) FROM '$p'")" "$(jq '.features | length' "$g")"
  # Australian longitudes are ~110..155 and latitudes ~-45..-9, so this pins [lon, lat] order.
  check_eq "$g coordinates are [lon, lat]" "true" \
    "$(jq 'all(.features[]; .geometry.coordinates as [$x, $y]
                 | $x > 110 and $x < 155 and $y > -45 and $y < -9)' "$g")"
  jq -r '.features[] | [.properties.id, .geometry.coordinates[0], .geometry.coordinates[1]] | @tsv' "$g" \
    > "$TMP/geo.tsv"
  check_eq "$g matches parquet (id, lon, lat, order)" 0 \
    "$(q "WITH g AS (
            SELECT row_number() OVER () AS rn, id, x, y
            FROM read_csv('$TMP/geo.tsv', delim = '\t', header = false,
                          columns = {id: 'VARCHAR', x: 'DOUBLE', y: 'DOUBLE'})),
          p AS (SELECT row_number() OVER (ORDER BY station_id) AS rn, station_id, lon, lat FROM '$p')
          SELECT count(*) FROM p FULL JOIN g USING (rn)
          WHERE g.id IS DISTINCT FROM p.station_id OR g.x IS DISTINCT FROM p.lon OR g.y IS DISTINCT FROM p.lat")"
done

echo "# determinism"
build_run "$TMP/run2"
for f in work/norm/fuelcheck/stations.parquet work/norm/fuelcheck/unmapped_brands.json \
         work/norm/servosaver/stations.parquet work/norm/servosaver/unmapped_brands.json \
         work/site/stations/fuelcheck.geojson work/site/stations/servosaver.geojson; do
  if cmp -s "$TMP/run1/$f" "$TMP/run2/$f"; then pass "identical across runs: $f"
  else fail "differs across runs: $f"; fi
done

echo "# brand fallback (brands removed from a temp copy of brands.csv)"
grep -v -F -e "fuelcheck,$NSW_DROP_BRAND," -e "servosaver,$VIC_DROP_BRAND," \
  "$REPO/config/mappings/brands.csv" > "$TMP/brands.csv"
check_eq "temp brands.csv drops 2 rows" 2 \
  "$(( $(wc -l < "$REPO/config/mappings/brands.csv") - $(wc -l < "$TMP/brands.csv") ))"
build_run "$TMP/run3" "$TMP/brands.csv"
cd "$TMP/run3"
check_eq "fuelcheck fallback brand" "$NSW_DROP_EXPECT|false" \
  "$(q "SELECT DISTINCT brand || '|' || brand_mapped FROM '$FC' WHERE brand_source = '$NSW_DROP_BRAND'")"
check_eq "servosaver fallback brand" "$VIC_DROP_EXPECT|false" \
  "$(q "SELECT DISTINCT brand || '|' || brand_mapped FROM '$SS' WHERE brand_source = '$VIC_DROP_BRAND'")"
check_eq "fuelcheck unmapped_brands.json" "[\"$NSW_DROP_BRAND\"]" "$(cat work/norm/fuelcheck/unmapped_brands.json)"
check_eq "servosaver unmapped_brands.json" "[\"$VIC_DROP_BRAND\"]" "$(cat work/norm/servosaver/unmapped_brands.json)"
check_eq "fallback brand in geojson" "$NSW_DROP_EXPECT" \
  "$(jq -r --arg b "$NSW_DROP_EXPECT" '[.features[] | select(.properties.brand == $b)] | .[0].properties.brand' \
       work/site/stations/fuelcheck.geojson)"
check_eq "other stations unchanged by fallback" 0 \
  "$(q "SELECT count(*) FROM (
          SELECT * FROM '$TMP/run1/$FC' WHERE brand_source <> '$NSW_DROP_BRAND'
          EXCEPT SELECT * FROM '$FC')")"

echo
if [[ "$failures" -ne 0 ]]; then echo "$failures check(s) failed"; exit 1; fi
echo "all checks passed"
