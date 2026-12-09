-- Normalise FuelCheck (NSW + ACT) prices: docs/pipeline-contract.md §4.2, §4.5, §5.
-- Runs after fuelcheck_stations.sql; reads its stations.parquet for latest/<state>.json.

SET threads = 2;
SET memory_limit = '1GB';
SET TimeZone = 'UTC';

.shell mkdir -p work/norm/fuelcheck work/site/latest

SET VARIABLE fetched_at = (
    SELECT fetched_at FROM read_json('work/raw/fuelcheck/fetch.json', columns = {fetched_at: 'VARCHAR'})
);

-- Explicit types: auto-detection could misread dd/MM/yyyy `lastupdated` as MM/dd.
CREATE TEMP TABLE raw_prices AS
SELECT p.stationcode AS code, p.fueltype, p.price, p.lastupdated
FROM (
    SELECT unnest(prices) AS p
    FROM read_json('work/raw/fuelcheck/prices.json', columns = {
        prices: 'STRUCT(stationcode VARCHAR, fueltype VARCHAR, price DOUBLE, lastupdated VARCHAR)[]'
    })
);

CREATE TEMP TABLE fuel_map AS
SELECT source_code, canonical_code, category
FROM read_csv('config/mappings/fuel_types.csv', header = true, all_varchar = true)
WHERE source = 'fuelcheck';

-- Validate already enforces this; guarded again so a skipped validate can't drop rows silently.
CREATE TEMP TABLE check_fuel_codes AS
SELECT error('unmapped_fuel_codes: ' || coalesce(string_agg(DISTINCT r.fueltype, ',' ORDER BY r.fueltype), 'NULL'))
FROM raw_prices r ANTI JOIN fuel_map m ON r.fueltype = m.source_code
HAVING count(*) > 0;

CREATE TEMP TABLE mapped AS
SELECT r.*, m.canonical_code, m.category
FROM raw_prices r JOIN fuel_map m ON r.fueltype = m.source_code;

CREATE TEMP TABLE base_prices AS
SELECT
    'nsw:' || code AS station_id,
    canonical_code AS fuel_type,
    fueltype AS fuel_type_source,
    price::DECIMAL(6, 1) AS price_cpl,
    strptime(lastupdated, '%d/%m/%Y %H:%M:%S') AS price_updated_at,
    coalesce(price::DECIMAL(6, 1) NOT BETWEEN 80.0 AND 400.0, false) AS outlier,
    '{}'::JSON AS extras
FROM mapped
WHERE category <> 'electric';

-- §4.5 quality flags; median in DOUBLE so even-count medians are not rounded to DECIMAL(6,1).
CREATE TEMP TABLE fuel_medians AS
SELECT fuel_type, median(price_cpl::DOUBLE) AS m
FROM base_prices
GROUP BY fuel_type;

CREATE TEMP TABLE prices AS
SELECT
    b.station_id, b.fuel_type, b.fuel_type_source, b.price_cpl, b.price_updated_at, b.outlier,
    list_sort(list_filter([
        CASE WHEN b.outlier THEN 'outlier' END,
        CASE WHEN b.price_updated_at < getvariable('fetched_at')::TIMESTAMPTZ AT TIME ZONE 'UTC' - INTERVAL 30 DAY THEN 'stale' END,
        CASE WHEN abs(b.price_cpl::DOUBLE - fm.m) / fm.m > 0.4 THEN 'in_doubt' END,
        CASE WHEN b.price_cpl = 400.0 THEN 'placeholder' END
    ], lambda f: f IS NOT NULL)) AS flags,
    b.extras
FROM base_prices b
LEFT JOIN fuel_medians fm USING (fuel_type)
ORDER BY station_id, fuel_type;

CREATE TEMP TABLE stations AS
SELECT * FROM read_parquet('work/norm/fuelcheck/stations.parquet');

COPY (SELECT * FROM prices ORDER BY station_id, fuel_type)
TO 'work/norm/fuelcheck/prices.parquet' (FORMAT parquet);

COPY (
    SELECT
        (SELECT count(*) FROM stations) AS station_count,
        (SELECT count(*) FROM prices) AS price_rows,
        (SELECT count(*) FROM mapped WHERE category = 'electric') AS excluded_ev_rows,
        (SELECT count(*) FROM prices WHERE outlier) AS outlier_rows,
        (SELECT {
            in_doubt: count(*) FILTER (list_contains(flags, 'in_doubt')),
            outlier: count(*) FILTER (list_contains(flags, 'outlier')),
            placeholder: count(*) FILTER (list_contains(flags, 'placeholder')),
            stale: count(*) FILTER (list_contains(flags, 'stale'))
        } FROM prices) AS flag_counts
) TO 'work/norm/fuelcheck/stats.json' (FORMAT json);

CREATE TEMP TABLE station_prices AS
SELECT
    station_id,
    list({
        fuel_type: fuel_type, price_cpl: price_cpl,
        price_updated_at: strftime(price_updated_at, '%Y-%m-%dT%H:%M:%SZ'),
        outlier: outlier, flags: flags, extras: extras
    } ORDER BY fuel_type) AS prices
FROM prices
GROUP BY station_id;

CREATE TEMP TABLE latest_stations AS
SELECT
    s.state,
    s.station_id,
    {
        station_id: s.station_id, name: s.name, brand: s.brand, address: s.address,
        suburb: s.suburb, postcode: s.postcode, lat: s.lat, lon: s.lon,
        extras: s.extras::JSON,
        prices: coalesce(sp.prices, [])
    } AS station
FROM stations s
LEFT JOIN station_prices sp USING (station_id);

COPY (
    SELECT 'NSW' AS state, 'fuelcheck' AS source, getvariable('fetched_at') AS fetched_at,
        coalesce((SELECT list(station ORDER BY station_id) FROM latest_stations WHERE state = 'NSW'), []) AS stations
) TO 'work/site/latest/nsw.json' (FORMAT json);

COPY (
    SELECT 'ACT' AS state, 'fuelcheck' AS source, getvariable('fetched_at') AS fetched_at,
        coalesce((SELECT list(station ORDER BY station_id) FROM latest_stations WHERE state = 'ACT'), []) AS stations
) TO 'work/site/latest/act.json' (FORMAT json);
