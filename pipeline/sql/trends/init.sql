-- Trend aggregates (docs/pipeline-contract.md §9).
-- Reads every daily snapshot Parquet under TRENDS_SNAPSHOTS (glob) and materialises
-- the tables the emit_*.sql queries serialise. Run inside a persistent db so the
-- 128 shard emits don't rescan the Parquets.

SET threads = 4;
SET memory_limit = '2GB';
SET TimeZone = 'UTC';

CREATE OR REPLACE TABLE prices AS
SELECT
    snapshot_date AS d,
    station_id AS sid,
    fuel_type AS f,
    state,
    brand,
    price_cpl::DOUBLE AS p
FROM read_parquet(getenv('TRENDS_SNAPSHOTS'), hive_partitioning = true)
WHERE NOT outlier AND NOT list_contains(flags, 'placeholder');

CREATE OR REPLACE TABLE base AS
SELECT min(d) AS epoch, max(d) AS through FROM prices;

CREATE TEMP TABLE check_rows AS
SELECT error('empty: no usable price rows in ' || getenv('TRENDS_SNAPSHOTS'))
FROM prices HAVING count(*) = 0;

-- sha256 first byte mod 128; the web client derives the same shard from station_id.
CREATE OR REPLACE MACRO shard_of(sid) AS (
    (instr('0123456789abcdef', substr(sha256(sid), 1, 1)) - 1) * 16
    + instr('0123456789abcdef', substr(sha256(sid), 2, 1)) - 1
) % 128;

-- Per station × fuel: [day_offset, price_cpl * 10] pairs, day-ordered.
CREATE OR REPLACE TABLE series AS
SELECT sid, f, list([d - epoch, round(p * 10)::INTEGER] ORDER BY d) AS pts
FROM prices, base
GROUP BY sid, f;

CREATE OR REPLACE TABLE stations AS
SELECT sid, shard_of(sid) AS shard, map(list(f), list(pts)) AS fuels
FROM series
GROUP BY sid;

CREATE OR REPLACE TABLE agg_daily AS
SELECT d, state, f,
    round(median(p), 1) AS m,
    round(quantile_cont(p, 0.10), 1) AS p10,
    round(quantile_cont(p, 0.90), 1) AS p90,
    count(*) AS n
FROM prices
GROUP BY d, state, f;

CREATE OR REPLACE TABLE top_brands AS
SELECT brand FROM prices
WHERE brand IS NOT NULL
GROUP BY brand ORDER BY count(*) DESC LIMIT 15;

-- ISO week = the Monday of that week.
CREATE OR REPLACE TABLE agg_weekly AS
SELECT date_trunc('week', d)::DATE AS w, prices.brand AS b, f,
    round(median(p), 1) AS m,
    count(*) AS n
FROM prices JOIN top_brands ON prices.brand = top_brands.brand
GROUP BY w, b, f;
