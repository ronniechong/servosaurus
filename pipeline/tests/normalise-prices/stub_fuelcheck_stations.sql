-- Minimal stand-in for fuelcheck_stations.sql (contract §4.1), used only until that step lands.
.shell mkdir -p work/norm/fuelcheck

COPY (
    SELECT
        'nsw:' || s.code AS station_id,
        'fuelcheck' AS source,
        CASE WHEN regexp_matches(trim(s.address), 'ACT \d{4}$') THEN 'ACT' ELSE 'NSW' END AS state,
        trim(s.name) AS name,
        trim(s.address) AS address,
        nullif(regexp_extract(trim(s.address), ',\s*([^,]+?)\s+(NSW|ACT)\s+\d{4}$', 1), '') AS suburb,
        nullif(regexp_extract(trim(s.address), '(NSW|ACT)\s+(\d{4})$', 2), '') AS postcode,
        coalesce(b.canonical_brand, nullif(trim(s.brand), '')) AS brand,
        s.brand AS brand_source,
        b.canonical_brand IS NOT NULL AS brand_mapped,
        s.location.latitude AS lat,
        s.location.longitude AS lon,
        (SELECT fetched_at FROM read_json('work/raw/fuelcheck/fetch.json', columns = {fetched_at: 'VARCHAR'}))::TIMESTAMPTZ AT TIME ZONE 'UTC' AS fetched_at,
        '{}'::JSON AS extras
    FROM (
        SELECT unnest(stations) AS s
        FROM read_json('work/raw/fuelcheck/prices.json', columns = {
            stations: 'STRUCT(code VARCHAR, brand VARCHAR, name VARCHAR, address VARCHAR, location STRUCT(latitude DOUBLE, longitude DOUBLE))[]'
        })
    )
    LEFT JOIN (
        SELECT source_key, canonical_brand FROM read_csv('config/mappings/brands.csv', header = true, all_varchar = true)
        WHERE source = 'fuelcheck'
    ) b ON b.source_key = s.brand
    ORDER BY station_id
) TO 'work/norm/fuelcheck/stations.parquet' (FORMAT parquet);
