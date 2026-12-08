-- Contract §3: validate work/raw/fuelcheck/prices.json. Each check raises
-- error('<check>: <detail>'); run with `duckdb -bail` so the first failure stops the run.

.mode trash
CREATE TEMP TABLE raw AS
SELECT content::JSON AS j FROM read_text('work/raw/fuelcheck/prices.json');

SELECT CASE WHEN missing <> '' THEN error('top_level_keys: missing or not an array: ' || missing) END
FROM (
    SELECT concat_ws(', ',
        CASE WHEN json_type(j, '$.stations') IS DISTINCT FROM 'ARRAY' THEN 'stations' END,
        CASE WHEN json_type(j, '$.prices') IS DISTINCT FROM 'ARRAY' THEN 'prices' END
    ) AS missing
    FROM raw
);

CREATE TEMP TABLE stations AS
SELECT
    s ->> '$.code' AS code,
    TRY_CAST(s ->> '$.location.latitude' AS DOUBLE) AS lat,
    TRY_CAST(s ->> '$.location.longitude' AS DOUBLE) AS lon
FROM (SELECT unnest(json_extract(j, '$.stations[*]')) AS s FROM raw);

CREATE TEMP TABLE prices AS
SELECT
    p ->> '$.stationcode' AS stationcode,
    p ->> '$.fueltype' AS fueltype,
    TRY_CAST(p ->> '$.price' AS DOUBLE) AS price
FROM (SELECT unnest(json_extract(j, '$.prices[*]')) AS p FROM raw);

SELECT CASE WHEN n NOT BETWEEN 2800 AND 3800
    THEN error('station_count: ' || n || ' stations, expected 2800-3800') END
FROM (SELECT count(*) AS n FROM stations);

SELECT CASE WHEN n > 0 THEN error('price_station_join: ' || n
    || ' price row(s) with no matching station, e.g. stationcode ' || example) END
FROM (
    SELECT count(*) AS n, min(coalesce(p.stationcode, 'NULL')) AS example
    FROM prices p ANTI JOIN stations s ON p.stationcode = s.code
);

SELECT CASE WHEN n > 0 THEN error('price_nulls: ' || n
    || ' price row(s) with null price, e.g. stationcode ' || example) END
FROM (
    SELECT count(*) AS n, min(coalesce(stationcode, 'NULL') || ' ' || coalesce(fueltype, 'NULL')) AS example
    FROM prices WHERE price IS NULL
);

SELECT CASE WHEN n > 0 THEN error('fuel_codes: unmapped fuelcheck code(s): ' || codes) END
FROM (
    SELECT count(*) AS n, string_agg(DISTINCT coalesce(p.fueltype, 'NULL'), ', ' ORDER BY coalesce(p.fueltype, 'NULL')) AS codes
    FROM prices p ANTI JOIN (
        SELECT source_code FROM read_csv('config/mappings/fuel_types.csv', all_varchar = true)
        WHERE source = 'fuelcheck'
    ) m ON p.fueltype = m.source_code
);

-- Australia incl. offshore NSW (Lord Howe Island, ~159.1E).
SELECT CASE WHEN n > 0 THEN error('coordinates: ' || n
    || ' station(s) with null or out-of-bbox lat/lon, e.g. code ' || example) END
FROM (
    SELECT count(*) AS n, min(coalesce(code, 'NULL')) AS example
    FROM stations
    WHERE lat IS NULL OR lon IS NULL
       OR lat NOT BETWEEN -44.0 AND -9.0
       OR lon NOT BETWEEN 112.0 AND 160.0
);
