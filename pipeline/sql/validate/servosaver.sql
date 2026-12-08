-- Contract §3: validate work/raw/servosaver/prices.json. Each check raises
-- error('<check>: <detail>'); run with `duckdb -bail` so the first failure stops the run.

.mode trash
CREATE TEMP TABLE raw AS
SELECT content::JSON AS j FROM read_text('work/raw/servosaver/prices.json');

SELECT CASE WHEN json_type(j, '$.fuelPriceDetails') IS DISTINCT FROM 'ARRAY'
    THEN error('top_level_keys: missing or not an array: fuelPriceDetails') END
FROM raw;

CREATE TEMP TABLE details AS
SELECT
    d ->> '$.fuelStation.id' AS station_id,
    TRY_CAST(d ->> '$.fuelStation.location.latitude' AS DOUBLE) AS lat,
    TRY_CAST(d ->> '$.fuelStation.location.longitude' AS DOUBLE) AS lon,
    json_extract(d, '$.fuelPrices[*]') AS fuel_prices
FROM (SELECT unnest(json_extract(j, '$.fuelPriceDetails[*]')) AS d FROM raw);

CREATE TEMP TABLE prices AS
SELECT
    station_id,
    p ->> '$.fuelType' AS fuel_type,
    TRY_CAST(p ->> '$.price' AS DOUBLE) AS price,
    TRY_CAST(p ->> '$.isAvailable' AS BOOLEAN) AS is_available
FROM (SELECT station_id, unnest(fuel_prices) AS p FROM details);

SELECT CASE WHEN n NOT BETWEEN 1400 AND 2100
    THEN error('station_count: ' || n || ' stations, expected 1400-2100') END
FROM (SELECT count(*) AS n FROM details);

-- price is null exactly when isAvailable = false; a missing isAvailable also fails.
SELECT CASE WHEN n > 0 THEN error('price_nulls: ' || n
    || ' price row(s) where null price does not match isAvailable = false, e.g. '
    || example) END
FROM (
    SELECT count(*) AS n,
        min(coalesce(fuel_type, 'NULL') || ' price=' || coalesce(price::VARCHAR, 'null')
            || ' isAvailable=' || coalesce(is_available::VARCHAR, 'null')) AS example
    FROM prices
    WHERE is_available IS NULL OR (price IS NULL) <> (NOT is_available)
);

SELECT CASE WHEN n > 0 THEN error('fuel_codes: unmapped servosaver code(s): ' || codes) END
FROM (
    SELECT count(*) AS n, string_agg(DISTINCT coalesce(p.fuel_type, 'NULL'), ', ' ORDER BY coalesce(p.fuel_type, 'NULL')) AS codes
    FROM prices p ANTI JOIN (
        SELECT source_code FROM read_csv('config/mappings/fuel_types.csv', all_varchar = true)
        WHERE source = 'servosaver'
    ) m ON p.fuel_type = m.source_code
);

SELECT CASE WHEN n > 0 THEN error('coordinates: ' || n
    || ' station(s) with null or out-of-bbox lat/lon, e.g. id ' || example) END
FROM (
    SELECT count(*) AS n, min(coalesce(station_id, 'NULL')) AS example
    FROM details
    WHERE lat IS NULL OR lon IS NULL
       OR lat NOT BETWEEN -44.0 AND -9.0
       OR lon NOT BETWEEN 112.0 AND 160.0
);
