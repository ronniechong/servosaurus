-- Normalise Servo Saver (VIC) prices: docs/pipeline-contract.md §4.2, §4.4, §5.
-- Runs after servosaver_stations.sql; reads its stations.parquet for latest/vic.json.

SET threads = 2;
SET memory_limit = '1GB';
SET TimeZone = 'UTC';

.shell mkdir -p work/norm/servosaver work/site/latest

SET VARIABLE fetched_at = (
    SELECT fetched_at FROM read_json('work/raw/servosaver/fetch.json', columns = {fetched_at: 'VARCHAR'})
);

CREATE TEMP TABLE raw_prices AS
SELECT d.fuelStation.id AS id, p.fuelType AS fueltype, p.price, p.isAvailable AS is_available, p.updatedAt AS updated_at
FROM (
    SELECT d, unnest(d.fuelPrices) AS p
    FROM (
        SELECT unnest(fuelPriceDetails) AS d
        FROM read_json('work/raw/servosaver/prices.json', columns = {
            fuelPriceDetails: 'STRUCT(fuelStation STRUCT(id VARCHAR), fuelPrices STRUCT(fuelType VARCHAR, isAvailable BOOLEAN, price DOUBLE, updatedAt VARCHAR)[])[]'
        })
    )
);

CREATE TEMP TABLE fuel_map AS
SELECT source_code, canonical_code, category
FROM read_csv('config/mappings/fuel_types.csv', header = true, all_varchar = true)
WHERE source = 'servosaver';

-- Validate already enforces this; guarded again so a skipped validate can't drop rows silently.
CREATE TEMP TABLE check_fuel_codes AS
SELECT error('unmapped_fuel_codes: ' || coalesce(string_agg(DISTINCT r.fueltype, ',' ORDER BY r.fueltype), 'NULL'))
FROM raw_prices r ANTI JOIN fuel_map m ON r.fueltype = m.source_code
HAVING count(*) > 0;

CREATE TEMP TABLE mapped AS
SELECT r.*, m.canonical_code, m.category
FROM raw_prices r JOIN fuel_map m ON r.fueltype = m.source_code;

CREATE TEMP TABLE prices AS
SELECT
    'vic:' || id AS station_id,
    canonical_code AS fuel_type,
    fueltype AS fuel_type_source,
    price::DECIMAL(6, 1) AS price_cpl,
    updated_at::TIMESTAMPTZ AT TIME ZONE 'UTC' AS price_updated_at,
    coalesce(price::DECIMAL(6, 1) NOT BETWEEN 80.0 AND 400.0, false) AS outlier,
    json_object('is_available', is_available) AS extras
FROM mapped
WHERE category <> 'electric'
ORDER BY station_id, fuel_type;

CREATE TEMP TABLE stations AS
SELECT * FROM read_parquet('work/norm/servosaver/stations.parquet');

COPY (SELECT * FROM prices ORDER BY station_id, fuel_type)
TO 'work/norm/servosaver/prices.parquet' (FORMAT parquet);

COPY (
    SELECT
        (SELECT count(*) FROM stations) AS station_count,
        (SELECT count(*) FROM prices) AS price_rows,
        (SELECT count(*) FROM mapped WHERE category = 'electric') AS excluded_ev_rows,
        (SELECT count(*) FROM prices WHERE outlier) AS outlier_rows
) TO 'work/norm/servosaver/stats.json' (FORMAT json);

CREATE TEMP TABLE station_prices AS
SELECT
    station_id,
    list({
        fuel_type: fuel_type, price_cpl: price_cpl,
        price_updated_at: strftime(price_updated_at, '%Y-%m-%dT%H:%M:%SZ'),
        outlier: outlier, extras: extras
    } ORDER BY fuel_type) AS prices
FROM prices
GROUP BY station_id;

CREATE TEMP TABLE latest_stations AS
SELECT
    s.station_id,
    {
        station_id: s.station_id, name: s.name, brand: s.brand, address: s.address,
        suburb: s.suburb, postcode: s.postcode, lat: s.lat, lon: s.lon,
        extras: s.extras::JSON,
        prices: coalesce(sp.prices, [])
    } AS station
FROM stations s
LEFT JOIN station_prices sp USING (station_id)
WHERE s.state = 'VIC';

COPY (
    SELECT 'VIC' AS state, 'servosaver' AS source, getvariable('fetched_at') AS fetched_at,
        coalesce((SELECT list(station ORDER BY station_id) FROM latest_stations), []) AS stations
) TO 'work/site/latest/vic.json' (FORMAT json);
