# Published data contract

The JSON files served under `data/` (deployed from the `data` branch to Pages) are
the public contract for every client that reads this site's data — the web app and
any other consumer. This file pins the shapes; changing them is a separate,
reviewed change.

**Compatibility rule: additive changes are safe, renames/removals are not.**
Clients must ignore unknown keys. New fields may appear without notice; existing
field names, types and units must not change without a deliberate versioned change
here first.

## Base layout

```
data/
  meta.json                     # run metadata + licences
  meta/<source>.json            # per-source detail (fuelcheck, servosaver)
  stations.geojson              # one Point feature per station
  latest/<state>.json           # nsw, act, vic — current prices
  trends/
    meta.json                   # coverage: epoch/through, fuels, states, shard count
    state-fuel-daily.json       # day × state × fuel aggregates
    brand-fuel-weekly.json      # ISO week × brand × fuel aggregates
    stations/shard-NNN.json     # per-station daily series, 128 shards (000–127)
```

## `meta.json`

```jsonc
{
  "generated_at": "2026-12-24T07:42:01Z",   // ISO-8601 UTC
  "licences": { "<source>": { "licence": "…", "attribution": "…", "terms": "…" } },
  "sources": {
    "<source>": {                            // fuelcheck | servosaver
      "last_attempt_at": "…Z",
      "last_success_at": "…Z",
      "status": "ok",
      "station_count": 3310,
      "price_rows": 9733,
      "flag_counts": { "stale": 0, "in_doubt": 0, "outlier": 0, "placeholder": 0 }
    }
  }
}
```

## `stations.geojson`

GeoJSON `FeatureCollection`. Each feature:

```jsonc
{ "type": "Feature",
  "geometry": { "type": "Point", "coordinates": [lon, lat] },
  "properties": { "id": "nsw:1005", "name": "…", "brand": "…|null",
                  "state": "NSW|ACT|VIC", "suburb": "…|null", "postcode": "…|null" } }
```

## `latest/<state>.json`

```jsonc
{
  "state": "NSW|ACT|VIC",
  "source": "fuelcheck|servosaver",
  "fetched_at": "…Z",
  "stations": [ {
    "station_id": "nsw:1005",          // joins to geojson properties.id
    "name": "…", "brand": "…|null",
    "address": "…", "suburb": "…|null", "postcode": "…|null",
    "lat": -33.0, "lon": 151.0,        // may be absent → use geojson geometry
    "extras": { "opening_hours": …, "brand_type": "…" },   // optional
    "prices": [ {
      "fuel_type": "U91",              // canonical code (config/mappings/fuel_types.csv)
      "price_cpl": 189.9,              // cents/litre; null when unpriced
      "price_updated_at": "…Z|null",
      "outlier": false,
      "flags": ["stale|in_doubt|outlier|placeholder"],
      "extras": { "is_available": true }   // optional
    } ]
  } ]
}
```

## `trends/*`

Aggregates rebuilt in full after every daily snapshot; history grows from `epoch`.

- `meta.json`: `{ generated_at, epoch, through, fuels[], states[], stations, shards }` —
  `epoch`/`through` are ISO dates (`YYYY-MM-DD`), all rows sit inside that range.
- `state-fuel-daily.json`: rows `{ d, s, f, m, p10, p90, n }` — date, state, fuel
  code, median / p10 / p90 cents per litre, station count. `m`/`p10`/`p90` may be
  `null` for sparse fuel×state days — clients must skip those rows, not chart them.
- `brand-fuel-weekly.json`: rows `{ w, b, f, m, n }` — ISO week start date, brand,
  fuel, median, station count. `m` may be `null`.
- `stations/shard-NNN.json`: `{ "e": "<epoch>", "s": { "<station_id>": { "<fuel>":
  [[dayOffset, cpl×10], …] } } }`. Packed pairs: day offset from `e`, price as
  integer tenths of a cent — the price may be `null` on days the fuel went
  unreported (skip those points). Shard index = `sha256(station_id)[0] % 128`;
  file name `shard-%03d.json`. Rows exclude `outlier`/`placeholder`;
  `stale`/`in_doubt` are included by design.

## Units and conventions

- Prices: cents per litre, decimal (`189.9`). Trends station series pack as int ×10.
- Timestamps: ISO-8601 UTC (`…Z`); dates: `YYYY-MM-DD` UTC. Convert to local for
  display only.
- `state` is `NSW|ACT|VIC`; file names are lowercase (`latest/nsw.json`).
- A missing/null field means unknown — never infer values not present.
