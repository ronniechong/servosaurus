# Pipeline contract (M1)

Shared interfaces between the fetch, validate, normalise, publish and snapshot steps.
Every M1 task builds against this file. Changing it is a separate, reviewed change —
tasks must not redefine these shapes inside their own lane.

## 1. Run layout

Each workflow run works in a scratch directory `work/` at the repo root (gitignored).

```
work/
  raw/<source>/<endpoint>.json   # fetch output, byte-for-byte response body
  raw/<source>/fetch.json        # fetch manifest (§2)
  norm/<source>/stations.parquet # normalise output (§4)
  norm/<source>/prices.parquet
  norm/<source>/unmapped_brands.json  # ["…"], written by the stations step
  norm/<source>/stats.json            # counts, written by the prices step (§6)
  site/                          # files this run contributes to the data branch (§5)
```

`<source>` is `fuelcheck` (NSW + ACT) or `servosaver` (VIC). All steps run from the repo
root. All timestamps are UTC ISO-8601 with `Z`.

## 2. Fetch (Rust CLI, `pipeline/fetch/`)

```
servo-fetch fuelcheck --out work/raw/fuelcheck [--with-reference]
servo-fetch servosaver --out work/raw/servosaver [--prices] [--reference]
```

- Credentials from environment only: `NSW_API_KEY`, `NSW_BASIC_AUTH`, `VIC_CONSUMER_ID`.
  Never printed, never written to disk.
- `fuelcheck`: one token per run, then `prices.json`; with `--with-reference` also
  `lovs.json` using the same token.
- `servosaver`: `--prices` → `prices.json`; `--reference` → `reference-stations.json`,
  `reference-types.json`, `reference-brands.json`.
- Retries: exponential backoff on network errors and 5xx (max 3 attempts). VIC 429 → wait
  a full 60 s, then retry. 403 is never retried.
- Exit codes: `0` all requested endpoints saved; `1` any endpoint failed (partial files may
  exist — later steps must not run); `2` configuration error (missing env, bad args).

`fetch.json`:

```json
{
  "source": "fuelcheck",
  "fetched_at": "2026-12-06T18:54:00Z",
  "calls": 3,
  "endpoints": [
    {"name": "prices", "file": "prices.json", "status": 200, "bytes": 1795230,
     "attempts": 1, "fetched_at": "2026-12-06T18:54:03Z"}
  ]
}
```

`calls` counts every HTTP request made, including the token call and retries.

## 3. Validate (DuckDB SQL, `pipeline/sql/validate/`)

```
duckdb -bail -c ".read pipeline/sql/validate/<source>.sql"
```

Reads `work/raw/<source>/*.json` and `config/mappings/*.csv`. A failed check raises via
`error('<check>: <detail>')` → non-zero exit → the run stops and the data branch is left
untouched (last good data stays live).

Checks (all must pass):

| Check | fuelcheck | servosaver |
|---|---|---|
| Top-level keys present | `stations`, `prices` | `fuelPriceDetails` |
| Station count in range | 2,800–3,800 | 1,400–2,100 |
| Every price joins a station | `prices.stationcode` → `stations.code` | n/a (nested) |
| Price nulls | no null `price` | `price` null ⇔ `isAvailable = false` |
| Fuel codes | every code in `fuel_types.csv` for the source, else **fail** | same |
| Coordinates | lat/lon non-null, inside Australia bbox | same |

Unmapped brands are **not** a validation failure (§4.3).

## 4. Normalise (DuckDB SQL, `pipeline/sql/normalise/`)

```
duckdb -bail -c ".read pipeline/sql/normalise/<source>_stations.sql"
duckdb -bail -c ".read pipeline/sql/normalise/<source>_prices.sql"
```

Writes `work/norm/<source>/stations.parquet` and `prices.parquet`. The stations step
also writes `unmapped_brands.json` and `work/site/stations/<source>.geojson`; the prices
step (which runs second) writes `stats.json` and `work/site/latest/<state>.json`.

### 4.1 Stations — core columns

| Column | Type | Rule |
|---|---|---|
| `station_id` | VARCHAR | `nsw:<code>` for every fuelcheck station (incl. ACT); `vic:<id>` |
| `source` | VARCHAR | `fuelcheck` / `servosaver` |
| `state` | VARCHAR | `ACT` iff address ends `ACT <4-digit postcode>`, else `NSW`; VIC → `VIC` |
| `name`, `address` | VARCHAR | As published, trimmed |
| `suburb`, `postcode` | VARCHAR | Parsed from address: fuelcheck `…, SUBURB NSW 2257`; servosaver `…, SUBURB, 3723`. Unparseable → NULL |
| `brand` | VARCHAR | `brands.csv` canonical if mapped, else fallback (§4.3) |
| `brand_source` | VARCHAR | Original value (NSW brand name / VIC `brandId`) |
| `brand_mapped` | BOOLEAN | Whether `brands.csv` had a row |
| `lat`, `lon` | DOUBLE | WGS84 |
| `fetched_at` | TIMESTAMP | From `fetch.json` |
| `extras` | JSON | Source-specific (§4.4) |

### 4.2 Prices — core columns

| Column | Type | Rule |
|---|---|---|
| `station_id` | VARCHAR | As §4.1 |
| `fuel_type` | VARCHAR | Canonical code from `fuel_types.csv` |
| `fuel_type_source` | VARCHAR | Original code |
| `price_cpl` | DECIMAL(6,1) | Cents/litre; NULL only for VIC unavailable rows |
| `price_updated_at` | TIMESTAMP | NSW `lastupdated` parsed as UTC; VIC `updatedAt` |
| `outlier` | BOOLEAN | `price_cpl` outside 80.0–400.0 (flag only — never dropped or altered) |
| `flags` | VARCHAR[] | Quality tags (§4.5), sorted; `[]` when none |
| `extras` | JSON | Source-specific (§4.4) |

EV rows (`category = electric`) are **excluded** from prices output and counted in
`meta.json` (`excluded_ev_rows`).

### 4.3 Brand fallback

Unmapped brand → fuelcheck: the source `brand` string trimmed; servosaver: the
reference-data brand name for `brandId`; neither available → NULL (shown as unknown).
Every unmapped value is listed in `meta.json` `unmapped_brands`. Never fails the run.

`brands.csv` also carries an optional `logo` column: `canonical_brand` → badge
file under `web/public/brands/` (provenance in that folder's README). Web-only;
the pipeline ignores it.

### 4.4 Extras (per source, only what the source provides)

| Source | Station `extras` | Price `extras` |
|---|---|---|
| fuelcheck | `{}` | `{}` |
| servosaver | `opening_hours` (source object or null), `brand_type` (`major`/`independent`) | `is_available` |

No back-filling: a field a source never provides is absent, not null-padded.

### 4.5 Price quality flags

Flags mark prices that may not be accurate. They never drop or alter a row. Each is a
deterministic rule over this run's prices output (EV rows already excluded):

| Flag | Rule |
|---|---|
| `outlier` | `outlier` is true (§4.2) |
| `stale` | `price_updated_at < fetched_at - INTERVAL 30 DAY` |
| `in_doubt` | `abs(price_cpl - m) / m > 0.4`, where `m` = `median(price_cpl)` over this run's rows with the same `fuel_type` (one source per run) |
| `placeholder` | `price_cpl = 400.0` |

`outlier`, `in_doubt` and `placeholder` never apply when `price_cpl` is NULL; `stale`
can. `outlier` stays a separate column and always equals `'outlier' IN flags`.

## 5. Site files (`work/site/` → `data` branch)

Normalise (and publish, for `meta/`) write this run's site files:

```
work/site/latest/<state>.json         # nsw.json, act.json, vic.json — one per state in source
work/site/stations/<source>.geojson   # this source's stations
work/site/meta/<source>.json          # this source's meta block (§6)
```

`latest/<state>.json`:

```json
{
  "state": "VIC", "source": "servosaver", "fetched_at": "…Z",
  "stations": [
    {"station_id": "vic:…", "name": "…", "brand": "…", "address": "…",
     "suburb": "…", "postcode": "…", "lat": -37.1, "lon": 146.0,
     "extras": {"opening_hours": null, "brand_type": "independent"},
     "prices": [{"fuel_type": "U91", "price_cpl": 218.9,
                 "price_updated_at": "…Z", "outlier": false, "flags": [],
                 "extras": {"is_available": true}}]}
  ]
}
```

Stations and prices sorted by `station_id`, then `fuel_type` (deterministic output).

`stations/<source>.geojson`: FeatureCollection; Point geometry `[lon, lat]`; properties
`id`, `name`, `brand`, `state`, `suburb`, `postcode`.

Only stations present in this run's pull are written (delisted stations drop off the site).

## 6. Publish (`pipeline/publish/`)

```
pipeline/publish/publish.sh <source>
```

1. Fetch the current `data` branch into a temp dir (empty if it doesn't exist yet).
2. Replace only this source's files with `work/site/*` (other sources untouched —
   read-then-write).
3. Rebuild `stations.geojson` by merging all `stations/*.geojson`.
4. Rebuild `meta.json` from all `meta/*.json`.
5. One orphan commit, force-push `data`. Runs inside the `data-branch` concurrency group
   (serialised, never cancelled).

Publish runs only after validate and normalise succeed. A failed run writes nothing.
Publish writes `work/site/meta/<source>.json` itself, from `fetch.json`,
`norm/<source>/stats.json` (`station_count`, `price_rows`, `excluded_ev_rows`,
`outlier_rows`, `flag_counts`) and `norm/<source>/unmapped_brands.json`.
`flag_counts` has every §4.5 flag as a key, counting rows carrying it (0 when none).

`meta/<source>.json` (and `meta.json` = `{"generated_at": "…Z", "sources": {<source>: …}}`):

```json
{
  "last_attempt_at": "…Z", "last_success_at": "…Z", "status": "ok",
  "calls_this_run": 2, "calls_month_to_date": 41, "calls_month_estimate": 210,
  "station_count": 3292, "price_rows": 9657,
  "excluded_ev_rows": 902, "outlier_rows": 3,
  "flag_counts": {"in_doubt": 15, "outlier": 3, "placeholder": 0, "stale": 175},
  "unmapped_brands": []
}
```

`calls_month_to_date` carries over from the previous `meta/<source>.json` on the data
branch and resets on a new UTC month; `calls_month_estimate` = month-to-date ÷ elapsed
days × days in month.

Top-level `meta.json` also carries a `licences` block keyed by each published source
(`licence`, `attribution`, `terms`), and publish writes a `NOTICE` file at the branch
root naming both source licences, the derived-dataset licence (CC BY-SA 4.0) and the
modification note — share-alike obligations travel with the data itself, not just the site.

## 7. Daily snapshot (`pipeline/sql/snapshot/`)

Reads the `data` branch `latest/*.json` (same files the site uses) and writes
`snapshots/year=YYYY/month=MM/YYYY-MM-DD.parquet` (`snapshot_date` = Australia/Sydney
local date). One row per `(snapshot_date, station_id, fuel_type)`; rows sorted by that key;
re-running on identical input produces identical rows (no duplicates). Uploaded with
`hf upload` to the private dataset (`HF_TOKEN`, `HF_DATASET` from Actions secrets/vars).

## 8. Schedules (UTC cron, AEDT)

| Workflow | Cron | Calls |
|---|---|---|
| `ingest-nsw` | `0 20,1 * * *` (7am / 12pm Sydney) — the 01:00 run passes `--with-reference`. A third 6pm slot was dropped: GitHub never fired it | 2 per run, 3 on the reference run |
| `ingest-vic` | `0 23 * * *` (10am Melbourne) | 1 |
| `refresh-reference` | `30 23 * * *` (VIC reference only) | 3 |
| `daily-snapshot` | `30 1 * * *` (after the midday NSW run) | 0 |
| `aggregate-trends` | after each `daily-snapshot` success (`workflow_run`) | 0 |

NSW projection: (2 + 3) × 31 = **155 calls/month** (< 250 M1 target).
Scheduled runs often start hours late (GitHub queueing); healthchecks.io
checks alert on a missed day rather than on lateness.

## 9. Trends (`pipeline/sql/trends/` + `pipeline/publish/publish-trends.sh`)

`aggregate-trends` runs after each successful `daily-snapshot` (and on dispatch). It
downloads every `snapshots/**/*.parquet` from the private HF dataset (`hf download`),
rebuilds the trend JSONs in full (idempotent — no incremental state to drift), then
replaces only the `trends/` subtree on the `data` branch (same read-modify-write +
force-with-lease pattern as §6, inside the `data-branch` concurrency group).

Row filter: rows flagged `outlier` or `placeholder` are excluded; `stale` and
`in_doubt` rows are kept.

Outputs (`work/site/trends/` → `trends/` on the data branch, served under `data/trends/`):

- `meta.json` — `generated_at`, `epoch`/`through` dates, `fuels`, `states`,
  `stations`, `shards`.
- `state-fuel-daily.json` — `[{d, s, f, m, p10, p90, n}]` — per date × state × fuel:
  median, p10, p90 c/l and station count.
- `brand-fuel-weekly.json` — `[{w, b, f, m, n}]` — per ISO-week (Monday) × brand × fuel
  median for the top 15 brands by row count.
- `stations/shard-NNN.json` (128 files, `NNN` zero-padded) — packed per-station series:
  `{"e": epoch, "s": {<station_id>: {<fuel>: [[day_offset, price_cpl*10], …]}}}`.
  Shard = first byte of `sha256(station_id)` mod 128; the web client derives the same
  shard and lazy-loads it for a station's price history. Empty shards emit `"s": {}`.

Environment for `pipeline/sql/trends/trends.sh`: `TRENDS_SNAPSHOTS` (Parquet glob,
default `work/hf/snapshots/**/*.parquet`), `TRENDS_NOW`, `TRENDS_OUT`.

## 10. Pinned tools

DuckDB CLI 2.0.1, `hf` CLI 2.5.0, Rust stable pinned via `rust-toolchain.toml`. Actions
pinned by SHA.

## 11. Tests

- Each SQL/script lane ships `pipeline/tests/<lane>/test.sh`: runs from the repo root,
  builds its own `work/` from `fixtures/` (synthesising `fetch.json` where needed), exits
  non-zero on failure. CI runs every `pipeline/tests/*/test.sh`.
- The Rust CLI is tested with `cargo test` against a local mock server — never the live
  APIs.

