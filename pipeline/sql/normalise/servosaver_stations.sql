-- Normalise Servo Saver (VIC) stations. Contract §4.1, §4.3, §4.4, §5.
-- Run from the repo root:
--   duckdb -bail -c ".read pipeline/sql/normalise/servosaver_stations.sql"
-- Needs work/raw/servosaver/prices.json, reference-brands.json and fetch.json.

SET threads = 1;
SET TimeZone = 'UTC';
.shell mkdir -p work/norm/servosaver work/site/stations

CREATE TEMP TABLE run AS
SELECT (fetched_at::TIMESTAMPTZ AT TIME ZONE 'UTC') AS fetched_at
FROM read_json('work/raw/servosaver/fetch.json', columns = {fetched_at: 'VARCHAR'});

CREATE TEMP TABLE brand_map AS
SELECT source_key, canonical_brand
FROM read_csv('config/mappings/brands.csv', header = true, all_varchar = true)
WHERE source = 'servosaver';

CREATE TEMP TABLE ref_brands AS
SELECT trim(b.id) AS id, nullif(trim(b.name), '') AS name, nullif(trim(b.type), '') AS type
FROM (
    SELECT unnest(brands) AS b
    FROM read_json('work/raw/servosaver/reference-brands.json',
                   columns = {brands: 'STRUCT(id VARCHAR, name VARCHAR, type VARCHAR)[]'})
);

-- Stations come from the prices pull, not reference data, so delisted stations drop off.
CREATE TEMP TABLE raw_stations AS
SELECT
    trim(s.id)           AS id,
    trim(s.name)         AS name,
    trim(s.address)      AS address,
    trim(s.brandId)      AS brand_id,
    s.contactPhone       AS phone,
    s.openingHours       AS opening_hours,
    s.location.latitude::DOUBLE  AS lat,
    s.location.longitude::DOUBLE AS lon
FROM (
    SELECT unnest(fuelPriceDetails).fuelStation AS s
    FROM read_json('work/raw/servosaver/prices.json',
                   columns = {fuelPriceDetails: 'STRUCT(fuelStation STRUCT(id VARCHAR, name VARCHAR, address VARCHAR, brandId VARCHAR, contactPhone VARCHAR, openingHours JSON, location STRUCT(latitude DOUBLE, longitude DOUBLE)))[]'},
                   maximum_object_size = 268435456)
);

-- Addresses look like "…, SUBURB, 3723".
CREATE TEMP TABLE stations AS
SELECT
    'vic:' || r.id AS station_id,
    'servosaver' AS source,
    'VIC' AS state,
    r.name,
    r.address,
    nullif(trim(regexp_extract(r.address, '(?:^|,)\s*([^,]+?),\s*\d{4}$', 1)), '') AS suburb,
    nullif(regexp_extract(r.address, ',\s*(\d{4})$', 1), '') AS postcode,
    coalesce(m.canonical_brand, b.name) AS brand,
    r.brand_id AS brand_source,
    m.source_key IS NOT NULL AS brand_mapped,
    r.lat,
    r.lon,
    (SELECT fetched_at FROM run) AS fetched_at,
    json_object(
        'phone', r.phone,
        'opening_hours', r.opening_hours,
        'brand_type', b.type
    ) AS extras
FROM raw_stations r
LEFT JOIN brand_map m ON m.source_key = r.brand_id
LEFT JOIN ref_brands b ON b.id = r.brand_id;

COPY (SELECT * FROM stations ORDER BY station_id)
TO 'work/norm/servosaver/stations.parquet' (FORMAT parquet);

COPY (
    SELECT coalesce(to_json(list(brand_source ORDER BY brand_source)), '[]')
    FROM (SELECT DISTINCT brand_source FROM stations WHERE NOT brand_mapped)
) TO 'work/norm/servosaver/unmapped_brands.json'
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
) TO 'work/site/stations/servosaver.geojson'
  (FORMAT csv, HEADER false, QUOTE '', ESCAPE '', DELIMITER '\x01');
