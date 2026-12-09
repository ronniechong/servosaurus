-- Daily snapshot: docs/pipeline-contract.md §7.
-- Reads the data branch's latest/*.json (checked out at work/data/) and writes
-- work/snapshot/snapshot.parquet; snapshot.sh moves it to its dated path.
-- SNAPSHOT_NOW (UTC, set by snapshot.sh) fixes the Australia/Sydney snapshot_date.

SET threads = 1;
SET memory_limit = '1GB';
SET TimeZone = 'UTC';

SET VARIABLE snapshot_date = (
    (getenv('SNAPSHOT_NOW')::TIMESTAMPTZ AT TIME ZONE 'Australia/Sydney')::DATE
);

CREATE TEMP TABLE latest AS
SELECT state, source, fetched_at, unnest(stations) AS s
FROM read_json('work/data/latest/*.json', format = 'auto', columns = {
    state: 'VARCHAR',
    source: 'VARCHAR',
    fetched_at: 'VARCHAR',
    stations: 'STRUCT(station_id VARCHAR, brand VARCHAR, prices STRUCT(fuel_type VARCHAR, price_cpl DECIMAL(6, 1), price_updated_at VARCHAR, outlier BOOLEAN, flags VARCHAR[], extras JSON)[])[]'
});

CREATE TEMP TABLE latest_prices AS
SELECT state, source, fetched_at, s.station_id, s.brand, unnest(s.prices) AS p
FROM latest;

-- The one place latest/*.json price fields map to snapshot columns.
CREATE TEMP TABLE snapshot AS
SELECT
    getvariable('snapshot_date') AS snapshot_date,
    station_id,
    p.fuel_type AS fuel_type,
    state,
    source,
    fetched_at::TIMESTAMPTZ AT TIME ZONE 'UTC' AS fetched_at,
    brand,
    p.price_cpl AS price_cpl,
    p.price_updated_at::TIMESTAMPTZ AT TIME ZONE 'UTC' AS price_updated_at,
    p.outlier AS outlier,
    p.flags AS flags,
    p.extras::VARCHAR AS price_extras
FROM latest_prices;

CREATE TEMP TABLE check_snapshot_date AS
SELECT error('snapshot_date: SNAPSHOT_NOW missing or not a timestamp')
WHERE getvariable('snapshot_date') IS NULL;

CREATE TEMP TABLE check_rows AS
SELECT error('empty: no price rows in work/data/latest/*.json')
FROM snapshot HAVING count(*) = 0;

CREATE TEMP TABLE check_keys AS
SELECT error('null_key: ' || count(*) || ' rows with null station_id or fuel_type')
FROM snapshot WHERE station_id IS NULL OR fuel_type IS NULL
HAVING count(*) > 0;

CREATE TEMP TABLE check_duplicates AS
SELECT error('duplicate_key: ' || string_agg(station_id || '/' || fuel_type, ',' ORDER BY station_id, fuel_type))
FROM (
    SELECT station_id, fuel_type FROM snapshot
    GROUP BY station_id, fuel_type HAVING count(*) > 1
)
HAVING count(*) > 0;

COPY (SELECT * FROM snapshot ORDER BY snapshot_date, station_id, fuel_type)
TO 'work/snapshot/snapshot.parquet' (FORMAT parquet, COMPRESSION zstd);
