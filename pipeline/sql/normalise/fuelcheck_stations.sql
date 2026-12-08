-- Normalise FuelCheck (NSW + ACT) stations. Contract §4.1, §4.3, §4.4, §5.
-- Run from the repo root:
--   duckdb -bail -c ".read pipeline/sql/normalise/fuelcheck_stations.sql"

SET threads = 1;
SET TimeZone = 'UTC';
.shell mkdir -p work/norm/fuelcheck work/site/stations

CREATE TEMP TABLE run AS
SELECT (fetched_at::TIMESTAMPTZ AT TIME ZONE 'UTC') AS fetched_at
FROM read_json('work/raw/fuelcheck/fetch.json', columns = {fetched_at: 'VARCHAR'});

CREATE TEMP TABLE brand_map AS
SELECT source_key, canonical_brand
FROM read_csv('config/mappings/brands.csv', header = true, all_varchar = true)
WHERE source = 'fuelcheck';

CREATE TEMP TABLE raw_stations AS
SELECT
    trim(s.code)    AS code,
    trim(s.name)    AS name,
    trim(s.address) AS address,
    trim(s.brand)   AS brand,
    s.location.latitude::DOUBLE  AS lat,
    s.location.longitude::DOUBLE AS lon
FROM (
    SELECT unnest(stations) AS s
    FROM read_json('work/raw/fuelcheck/prices.json',
                   columns = {stations: 'STRUCT(code VARCHAR, name VARCHAR, address VARCHAR, brand VARCHAR, location STRUCT(latitude DOUBLE, longitude DOUBLE))[]'},
                   maximum_object_size = 268435456)
);

-- Addresses look like "…, SUBURB NSW 2257"; variants seen: "NEW SOUTH WALES" for the state,
-- a comma before the state and a trailing ", AU". Suburb needs a comma to split it from the
-- street, otherwise it is unknown; the postcode only needs the state token. Some commas
-- split a building or lot from the street instead, so a candidate holding a number, a
-- street type or a state token is a street fragment and the suburb stays unknown.
CREATE TEMP TABLE parsed AS
SELECT
    r.*,
    nullif(trim(regexp_extract(r.address,
        ',\s*([^,]+?),?\s+(?:NSW|ACT|NEW SOUTH WALES),?\s+\d{4}(?:,\s*AU)?$', 1)), '') AS suburb_candidate
FROM raw_stations r;

CREATE TEMP TABLE stations AS
SELECT
    'nsw:' || r.code AS station_id,
    'fuelcheck' AS source,
    CASE WHEN regexp_matches(r.address, '\bACT\s+\d{4}$') THEN 'ACT' ELSE 'NSW' END AS state,
    r.name,
    r.address,
    CASE WHEN NOT regexp_matches(r.suburb_candidate,
        '(?i)\d|\b(?:road|rd|street|hwy|highway|ave|avenue|drive|dr|pde|parade|blvd|bvd|nsw|act)\b')
    THEN r.suburb_candidate END AS suburb,
    nullif(regexp_extract(r.address,
        '\b(?:NSW|ACT|NEW SOUTH WALES),?\s+(\d{4})(?:,\s*AU)?$', 1), '') AS postcode,
    coalesce(m.canonical_brand, nullif(r.brand, '')) AS brand,
    r.brand AS brand_source,
    m.source_key IS NOT NULL AS brand_mapped,
    r.lat,
    r.lon,
    (SELECT fetched_at FROM run) AS fetched_at,
    '{}'::JSON AS extras
FROM parsed r
LEFT JOIN brand_map m ON m.source_key = r.brand;

COPY (SELECT * FROM stations ORDER BY station_id)
TO 'work/norm/fuelcheck/stations.parquet' (FORMAT parquet);

COPY (
    SELECT coalesce(to_json(list(brand_source ORDER BY brand_source)), '[]')
    FROM (SELECT DISTINCT brand_source FROM stations WHERE NOT brand_mapped)
) TO 'work/norm/fuelcheck/unmapped_brands.json'
  (FORMAT csv, HEADER false, QUOTE '', ESCAPE '', DELIMITER '\x01');

COPY (
    SELECT json_object(
        'type', 'FeatureCollection',
        'features', coalesce(list(json_object(
            'type', 'Feature',
            'geometry', json_object('type', 'Point', 'coordinates', [lon, lat]),
            'properties', json_object(
                'id', station_id, 'name', name, 'brand', brand, 'state', state,
                'suburb', suburb, 'postcode', postcode)
        ) ORDER BY station_id), []))
    FROM stations
) TO 'work/site/stations/fuelcheck.geojson'
  (FORMAT csv, HEADER false, QUOTE '', ESCAPE '', DELIMITER '\x01');
