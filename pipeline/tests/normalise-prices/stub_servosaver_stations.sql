-- Minimal stand-in for servosaver_stations.sql (contract §4.1), used only until that step lands.
.shell mkdir -p work/norm/servosaver

COPY (
    SELECT
        'vic:' || s.id AS station_id,
        'servosaver' AS source,
        'VIC' AS state,
        trim(s.name) AS name,
        trim(s.address) AS address,
        nullif(regexp_extract(trim(s.address), ',\s*([^,]+),\s*\d{4}$', 1), '') AS suburb,
        nullif(regexp_extract(trim(s.address), ',\s*(\d{4})$', 1), '') AS postcode,
        b.canonical_brand AS brand,
        s.brandId AS brand_source,
        b.canonical_brand IS NOT NULL AS brand_mapped,
        s.location.latitude AS lat,
        s.location.longitude AS lon,
        (SELECT fetched_at FROM read_json('work/raw/servosaver/fetch.json', columns = {fetched_at: 'VARCHAR'}))::TIMESTAMPTZ AT TIME ZONE 'UTC' AS fetched_at,
        json_object(
            'phone', s.contactPhone,
            'opening_hours', s.openingHours,
            'brand_type', split_part(b.note, ';', 1)
        ) AS extras
    FROM (
        SELECT unnest(fuelPriceDetails).fuelStation AS s
        FROM read_json('work/raw/servosaver/prices.json', columns = {
            fuelPriceDetails: 'STRUCT(fuelStation STRUCT(id VARCHAR, name VARCHAR, address VARCHAR, brandId VARCHAR, contactPhone VARCHAR, location STRUCT(latitude DOUBLE, longitude DOUBLE), openingHours JSON))[]'
        })
    )
    LEFT JOIN (
        SELECT source_key, canonical_brand, note FROM read_csv('config/mappings/brands.csv', header = true, all_varchar = true)
        WHERE source = 'servosaver'
    ) b ON b.source_key = s.brandId
    ORDER BY station_id
) TO 'work/norm/servosaver/stations.parquet' (FORMAT parquet);
