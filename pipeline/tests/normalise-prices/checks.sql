-- Contract assertions for the prices step; each failure raises via error().
.mode trash
SET threads = 2;
SET memory_limit = '1GB';

CREATE MACRO assert_true(ok, msg) AS CASE WHEN coalesce(ok, false) THEN true ELSE error('FAIL ' || msg) END;

-- §4.2 schema
CREATE TEMP TABLE expected_schema AS SELECT * FROM (VALUES
    (1, 'station_id', 'VARCHAR'), (2, 'fuel_type', 'VARCHAR'), (3, 'fuel_type_source', 'VARCHAR'),
    (4, 'price_cpl', 'DECIMAL(6,1)'), (5, 'price_updated_at', 'TIMESTAMP'), (6, 'outlier', 'BOOLEAN'),
    (7, 'flags', 'VARCHAR[]'), (8, 'extras', 'JSON')) t(pos, column_name, column_type);
SELECT assert_true(
    (SELECT list(column_name || ' ' || column_type) FROM (DESCRIBE SELECT * FROM 'work/norm/fuelcheck/prices.parquet'))
      = (SELECT list(column_name || ' ' || column_type ORDER BY pos) FROM expected_schema),
    'fuelcheck prices.parquet schema');
SELECT assert_true(
    (SELECT list(column_name || ' ' || column_type) FROM (DESCRIBE SELECT * FROM 'work/norm/servosaver/prices.parquet'))
      = (SELECT list(column_name || ' ' || column_type ORDER BY pos) FROM expected_schema),
    'servosaver prices.parquet schema');

-- Independent counts straight from the raw fixture
CREATE TEMP TABLE electric AS
SELECT source, source_code FROM read_csv('config/mappings/fuel_types.csv', header = true, all_varchar = true)
WHERE category = 'electric';
CREATE TEMP TABLE nsw_raw AS
SELECT p.fueltype, p.price
FROM (SELECT unnest(prices) AS p FROM read_json('work/raw/fuelcheck/prices.json',
      columns = {prices: 'STRUCT(fueltype VARCHAR, price DOUBLE)[]'}));
CREATE TEMP TABLE nsw_stats AS SELECT * FROM read_json('work/norm/fuelcheck/stats.json');
CREATE TEMP TABLE vic_stats AS SELECT * FROM read_json('work/norm/servosaver/stats.json');

SELECT assert_true((SELECT excluded_ev_rows FROM nsw_stats) = 902, 'NSW excluded_ev_rows = 902');
SELECT assert_true((SELECT count(*) FROM nsw_raw WHERE fueltype IN (SELECT source_code FROM electric WHERE source = 'fuelcheck')) = 902,
    'NSW raw electric rows = 902');
SELECT assert_true((SELECT price_rows FROM nsw_stats) = (SELECT count(*) FROM nsw_raw) - 902, 'NSW price_rows = raw - EV');
SELECT assert_true((SELECT price_rows FROM nsw_stats) = (SELECT count(*) FROM 'work/norm/fuelcheck/prices.parquet'),
    'NSW price_rows = prices.parquet rows');
SELECT assert_true((SELECT outlier_rows FROM nsw_stats) = (
    SELECT count(*) FROM nsw_raw
    WHERE fueltype NOT IN (SELECT source_code FROM electric WHERE source = 'fuelcheck')
      AND (price < 80.0 OR price > 400.0)), 'NSW outlier_rows = direct query on raw fixture');
SELECT assert_true((SELECT outlier_rows FROM nsw_stats) = (SELECT count(*) FROM 'work/norm/fuelcheck/prices.parquet' WHERE outlier),
    'NSW outlier_rows = prices.parquet outliers');
SELECT assert_true((SELECT outlier_rows FROM nsw_stats) > 0, 'NSW fixture has outliers');
SELECT assert_true((SELECT count(*) FROM 'work/norm/fuelcheck/prices.parquet'
    WHERE fuel_type IN (SELECT source_code FROM electric WHERE source = 'fuelcheck')) = 0, 'NSW prices exclude EV');
SELECT assert_true((SELECT station_count FROM nsw_stats) = (SELECT count(*) FROM 'work/norm/fuelcheck/stations.parquet'),
    'NSW station_count = stations.parquet rows');
SELECT assert_true((SELECT count(*) FROM 'work/norm/fuelcheck/prices.parquet' WHERE price_cpl IS NULL) = 0, 'NSW no null prices');

-- NSW lastupdated parsed as UTC, no shift
SELECT assert_true((SELECT price_updated_at FROM 'work/norm/fuelcheck/prices.parquet'
    WHERE station_id = 'nsw:1' AND fuel_type = 'DL') = TIMESTAMP '2026-12-02 03:35:21', 'NSW lastupdated parsed as UTC');

-- VIC
CREATE TEMP TABLE vic_prices AS SELECT * FROM 'work/norm/servosaver/prices.parquet';
SELECT assert_true((SELECT count(*) FROM vic_prices WHERE price_cpl IS NULL) = 227, 'VIC 227 null-price rows');
SELECT assert_true((SELECT count(*) FROM vic_prices
    WHERE (price_cpl IS NULL) <> (extras->>'$.is_available' = 'false')) = 0, 'VIC price null <=> is_available=false');
SELECT assert_true((SELECT count(*) FROM vic_prices WHERE json_keys(extras) <> ['is_available']) = 0, 'VIC price extras keys');
SELECT assert_true((SELECT count(*) FROM vic_prices WHERE price_cpl IS NULL AND outlier) = 0, 'VIC null price never outlier');
SELECT assert_true((SELECT price_rows FROM vic_stats) = (SELECT count(*) FROM vic_prices), 'VIC price_rows');
SELECT assert_true((SELECT excluded_ev_rows FROM vic_stats) = 0, 'VIC excluded_ev_rows = 0');
SELECT assert_true((SELECT outlier_rows FROM vic_stats) = (SELECT count(*) FROM vic_prices WHERE outlier), 'VIC outlier_rows');
SELECT assert_true((SELECT count(*) FROM vic_prices WHERE fuel_type_source = 'DSL' AND fuel_type <> 'DL') = 0, 'VIC DSL -> DL');
SELECT assert_true((SELECT price_updated_at FROM vic_prices
    WHERE station_id = 'vic:y5r/ZoehrEkeX7eUXO7T4DmIY/gGvQ8dnE1gwSPNZ/8=' AND fuel_type = 'U91') = TIMESTAMP '2026-12-04 19:00:00',
    'VIC updatedAt kept as UTC');

-- §4.5 flags: every count from stats.json and prices.parquet equals a direct query on the raw fixtures
CREATE TEMP TABLE fuel_map AS
SELECT source, source_code, canonical_code, category
FROM read_csv('config/mappings/fuel_types.csv', header = true, all_varchar = true);
CREATE TEMP TABLE raw_all AS
SELECT 'fuelcheck' AS source, p.fueltype AS code, p.price, strptime(p.lastupdated, '%d/%m/%Y %H:%M:%S') AS ts
FROM (SELECT unnest(prices) AS p FROM read_json('work/raw/fuelcheck/prices.json',
      columns = {prices: 'STRUCT(fueltype VARCHAR, price DOUBLE, lastupdated VARCHAR)[]'}))
UNION ALL
SELECT 'servosaver', p.fuelType, p.price, p.updatedAt::TIMESTAMPTZ AT TIME ZONE 'UTC'
FROM (SELECT unnest(d.fuelPrices) AS p FROM (SELECT unnest(fuelPriceDetails) AS d FROM read_json('work/raw/servosaver/prices.json',
      columns = {fuelPriceDetails: 'STRUCT(fuelPrices STRUCT(fuelType VARCHAR, price DOUBLE, updatedAt VARCHAR)[])[]'})));
CREATE TEMP TABLE raw_fetch AS
SELECT 'fuelcheck' AS source, fetched_at::TIMESTAMPTZ AT TIME ZONE 'UTC' AS fetched_at
FROM read_json('work/raw/fuelcheck/fetch.json', columns = {fetched_at: 'VARCHAR'})
UNION ALL
SELECT 'servosaver', fetched_at::TIMESTAMPTZ AT TIME ZONE 'UTC'
FROM read_json('work/raw/servosaver/fetch.json', columns = {fetched_at: 'VARCHAR'});
CREATE TEMP TABLE expected_flags AS
UNPIVOT (
    SELECT r.source,
        count(*) FILTER (r.price < 80.0 OR r.price > 400.0) AS outlier,
        count(*) FILTER (r.ts < f.fetched_at - INTERVAL 30 DAY) AS stale,
        count(*) FILTER (abs(r.price - r.m) / r.m > 0.4) AS in_doubt,
        count(*) FILTER (r.price = 400.0) AS placeholder
    FROM (
        SELECT r.source, r.price, r.ts, median(r.price) OVER (PARTITION BY r.source, m.canonical_code) AS m
        FROM raw_all r JOIN fuel_map m ON m.source = r.source AND m.source_code = r.code
        WHERE m.category <> 'electric'
    ) r JOIN raw_fetch f USING (source)
    GROUP BY r.source
) ON outlier, stale, in_doubt, placeholder INTO NAME flag VALUE n;
CREATE TEMP TABLE stats_flags AS
UNPIVOT (
    SELECT source, unnest(flag_counts) FROM (
        SELECT 'fuelcheck' AS source, flag_counts FROM nsw_stats
        UNION ALL SELECT 'servosaver', flag_counts FROM vic_stats)
) ON in_doubt, outlier, placeholder, stale INTO NAME flag VALUE n;
CREATE TEMP TABLE all_prices AS
SELECT 'fuelcheck' AS source, * FROM 'work/norm/fuelcheck/prices.parquet'
UNION ALL SELECT 'servosaver', * FROM 'work/norm/servosaver/prices.parquet';
CREATE TEMP TABLE parquet_flags AS
SELECT source, flag, count(*) AS n FROM (SELECT source, unnest(flags) AS flag FROM all_prices) GROUP BY ALL;

SELECT assert_true((SELECT list(json_keys(to_json(flag_counts))) FROM (SELECT flag_counts FROM nsw_stats UNION ALL SELECT flag_counts FROM vic_stats))
    = [['in_doubt', 'outlier', 'placeholder', 'stale'], ['in_doubt', 'outlier', 'placeholder', 'stale']], 'stats flag_counts keys');
SELECT assert_true(e.n = s.n AND e.n = coalesce(p.n, 0),
    'flag_counts ' || e.source || ' ' || e.flag || ': raw=' || e.n || ' stats=' || coalesce(s.n::VARCHAR, 'NULL')
    || ' parquet=' || coalesce(p.n, 0))
FROM expected_flags e LEFT JOIN stats_flags s USING (source, flag) LEFT JOIN parquet_flags p USING (source, flag);
SELECT assert_true((SELECT count(*) FROM parquet_flags p ANTI JOIN expected_flags e USING (source, flag)) = 0, 'no unknown flags');
SELECT assert_true((SELECT string_agg(source || ':' || flag || '=' || n, ' ' ORDER BY source, flag) FROM expected_flags)
    = 'fuelcheck:in_doubt=15 fuelcheck:outlier=3 fuelcheck:placeholder=0 fuelcheck:stale=175 '
      || 'servosaver:in_doubt=35 servosaver:outlier=0 servosaver:placeholder=16 servosaver:stale=0', 'day-2 fixture flag counts');
SELECT assert_true((SELECT count(*) FROM all_prices WHERE outlier <> list_contains(flags, 'outlier')) = 0, 'outlier = ''outlier'' IN flags');
SELECT assert_true((SELECT count(*) FROM all_prices WHERE flags IS NULL OR flags <> list_sort(list_distinct(flags))) = 0,
    'flags sorted, distinct, never null');
SELECT assert_true((SELECT count(*) FROM all_prices WHERE price_cpl IS NULL
    AND list_has_any(flags, ['outlier', 'in_doubt', 'placeholder'])) = 0, 'null price carries only stale');
SELECT assert_true((SELECT flags FROM all_prices WHERE station_id = 'nsw:6' AND fuel_type = 'P95') = ['in_doubt', 'stale'],
    'NSW 94.0 c/L from 2017 -> in_doubt, stale');
SELECT assert_true((SELECT flags FROM all_prices WHERE station_id = 'nsw:17806' AND fuel_type = 'E85') = ['in_doubt', 'outlier', 'stale'],
    'NSW 475.0 c/L from 2025 -> in_doubt, outlier, stale');

-- §5 latest/<state>.json shape
CREATE TEMP TABLE latest AS
SELECT regexp_extract(filename, '([a-z]+)\.json$', 1) AS file_state, json_keys(content::JSON) AS top_keys,
    content::JSON->>'$.state' AS state, content::JSON->>'$.source' AS source, content::JSON->>'$.fetched_at' AS fetched_at
FROM read_text('work/site/latest/*.json');
SELECT assert_true((SELECT list(file_state ORDER BY file_state) FROM latest) = ['act', 'nsw', 'vic'], 'latest files act/nsw/vic');
SELECT assert_true((SELECT count(*) FROM latest WHERE top_keys <> ['state', 'source', 'fetched_at', 'stations']) = 0,
    'latest top-level keys');
SELECT assert_true((SELECT count(*) FROM latest WHERE upper(file_state) <> state
    OR source <> CASE file_state WHEN 'vic' THEN 'servosaver' ELSE 'fuelcheck' END
    OR fetched_at <> '2026-12-06T18:54:00Z') = 0, 'latest state/source/fetched_at');

CREATE TEMP TABLE latest_files AS
SELECT regexp_extract(filename, '([a-z]+)\.json$', 1) AS file_state, stations
FROM read_json('work/site/latest/*.json', filename = true, columns = {stations: 'JSON[]'});
CREATE TEMP TABLE latest_stations AS
SELECT file_state, unnest(generate_series(1, len(stations))) AS ord, unnest(stations) AS st
FROM latest_files;
CREATE TEMP TABLE latest_prices AS
SELECT file_state, station_id, unnest(generate_series(1, len(prices))) AS ord, unnest(prices) AS pr
FROM (SELECT file_state, st->>'$.station_id' AS station_id, (st->'$.prices')::JSON[] AS prices FROM latest_stations);

SELECT assert_true((SELECT count(*) FROM latest_stations WHERE json_keys(st) <>
    ['station_id', 'name', 'brand', 'address', 'suburb', 'postcode', 'lat', 'lon', 'extras', 'prices']) = 0, 'latest station keys');
SELECT assert_true((SELECT count(*) FROM latest_prices WHERE json_keys(pr) <>
    ['fuel_type', 'price_cpl', 'price_updated_at', 'outlier', 'flags', 'extras']) = 0, 'latest price keys');
SELECT assert_true((SELECT count(*) FROM latest_prices WHERE json_type(pr, '$.price_cpl') NOT IN ('DOUBLE', 'UBIGINT', 'BIGINT', 'NULL')
    OR json_type(pr, '$.outlier') <> 'BOOLEAN'
    OR json_type(pr, '$.flags') <> 'ARRAY'
    OR NOT regexp_matches(pr->>'$.price_updated_at', '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$')) = 0, 'latest price value types');
SELECT assert_true((SELECT count(*) FROM latest_stations WHERE json_type(st, '$.lat') <> 'DOUBLE' OR json_type(st, '$.lon') <> 'DOUBLE') = 0,
    'latest lat/lon numeric');
SELECT assert_true((SELECT count(*) FROM latest_stations WHERE file_state IN ('nsw', 'act') AND (st->'$.extras')::VARCHAR <> '{}') = 0,
    'NSW/ACT station extras {}');
SELECT assert_true((SELECT count(*) FROM latest_prices WHERE file_state IN ('nsw', 'act') AND (pr->'$.extras')::VARCHAR <> '{}') = 0,
    'NSW/ACT price extras {}');
SELECT assert_true((SELECT count(*) FROM latest_prices WHERE file_state = 'vic'
    AND (pr->>'$.price_cpl' IS NULL) <> (pr->>'$.extras.is_available' = 'false')) = 0, 'vic.json price null <=> is_available=false');
SELECT assert_true((SELECT count(*) FROM latest_prices WHERE file_state = 'vic' AND pr->>'$.price_cpl' IS NULL) = 227,
    'vic.json 227 unavailable rows');
SELECT assert_true((SELECT count(*) FROM latest_stations WHERE file_state = 'vic'
    AND json_keys(st->'$.extras') <> ['phone', 'opening_hours', 'brand_type']) = 0, 'vic.json station extras keys');

-- Every station from stations.parquet lands in its state's file; every price row lands too
SELECT assert_true((SELECT count(*) FROM latest_stations WHERE file_state = 'act') > 0, 'act.json has stations');
SELECT assert_true((
    SELECT count(*) FROM (
        SELECT lower(state) AS file_state, station_id FROM 'work/norm/fuelcheck/stations.parquet'
        UNION ALL SELECT lower(state), station_id FROM 'work/norm/servosaver/stations.parquet'
    ) s FULL JOIN (SELECT file_state, st->>'$.station_id' AS station_id FROM latest_stations) l USING (file_state, station_id)
    WHERE s.station_id IS NULL OR l.station_id IS NULL) = 0, 'latest stations = stations.parquet per state');
SELECT assert_true((SELECT count(*) FROM latest_prices WHERE file_state IN ('nsw', 'act')) = (SELECT price_rows FROM nsw_stats),
    'nsw+act price rows = NSW price_rows');
SELECT assert_true((SELECT count(*) FROM latest_prices WHERE file_state = 'vic') = (SELECT price_rows FROM vic_stats),
    'vic.json price rows = VIC price_rows');
SELECT assert_true((SELECT sum(json_array_length(pr, '$.flags')) FROM latest_prices)
    = (SELECT sum(len(flags)) FROM all_prices), 'latest flags = prices.parquet flags (total)');
SELECT assert_true((SELECT (pr->'$.flags')::VARCHAR FROM latest_prices WHERE station_id = 'nsw:6' AND pr->>'$.fuel_type' = 'P95')
    = '["in_doubt","stale"]', 'nsw.json flags for a stale in-doubt price');
SELECT assert_true((SELECT (pr->>'$.price_updated_at') FROM latest_prices WHERE station_id = 'nsw:1' AND pr->>'$.fuel_type' = 'DL')
    = '2026-12-02T03:35:21Z', 'nsw.json timestamp formatted UTC Z');

-- Deterministic ordering: stations by station_id, prices by fuel_type
SELECT assert_true((SELECT count(*) FROM (
    SELECT file_state, ord, row_number() OVER (PARTITION BY file_state ORDER BY st->>'$.station_id') AS want
    FROM latest_stations) WHERE ord <> want) = 0, 'latest stations sorted by station_id');
SELECT assert_true((SELECT count(*) FROM (
    SELECT ord, row_number() OVER (PARTITION BY file_state, station_id ORDER BY pr->>'$.fuel_type') AS want
    FROM latest_prices) WHERE ord <> want) = 0, 'latest prices sorted by fuel_type');
SELECT assert_true((SELECT count(*) FROM (
    SELECT row_number() OVER () AS ord, row_number() OVER (ORDER BY station_id, fuel_type) AS want
    FROM 'work/norm/fuelcheck/prices.parquet') WHERE ord <> want) = 0, 'NSW prices.parquet sorted');
SELECT assert_true((SELECT count(*) FROM (
    SELECT row_number() OVER () AS ord, row_number() OVER (ORDER BY station_id, fuel_type) AS want
    FROM 'work/norm/servosaver/prices.parquet') WHERE ord <> want) = 0, 'VIC prices.parquet sorted');
