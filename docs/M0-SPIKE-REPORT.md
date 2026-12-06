# M0 Spike Report

> Status: **PARTIAL — day 1 of 3-day pull requirement complete** (2026-12-06 UTC).
> Days 2–3 pulls pending to confirm stability of counts/shapes.
> Tools: curl + jq + python3 + DuckDB. No Rust, no app code, per M0 rules.

## Headline findings

1. **Tasmania is absent.** Zero TAS stations in either NSW endpoint (3,293 stations,
   all `state:"NSW"`; 0 addresses matching `TAS`). The plan's §4.1 claim that "v2
   endpoints return NSW and Tasmania combined" does not hold today. ACT **is** present
   (see rule below). → Recommended addendum: either TAS needs a different
   endpoint/product, or v1 scope becomes NSW+ACT+VIC.
2. **`state` field is useless for ACT.** All 3,293 stations report `state:"NSW"`;
   ACT stations exist but are identified only by address (69 stations ending
   `… ACT <postcode>`).
3. **`stationid`/`brandid` are vestigial** — 0% populated in both the prices endpoint
   and `lovs` stations. The only working join is `stations[].code` ↔
   `prices[].stationcode` (100% coverage, 0 orphans).
4. **NSW timestamps are UTC.** `lastupdated` (`dd/MM/yyyy HH:mm:ss`) — freshest row was
   75 s old when parsed as UTC; if it were Sydney local it would have been ~11 h ahead.
   VIC `updatedAt` is ISO-8601 `Z` — explicitly UTC. Confirms §4.1/§7 "store UTC".
5. **No phone, no AdBlue, no stock availability in NSW data.** Union of station fields
   across both endpoints: `address, brand, brandid, code, location, name, state,
   stationid`. Nothing else exists. (VIC *does* have `contactPhone` — 100% populated —
   plus an unplanned bonus field `openingHours`.)
6. **900 zero-price rows — all EV.** `price:0` occurs only on `fueltype:"EV"`. Rule
   candidate: `price==0` → not a displayable fuel price (free charging or unpriced);
   do not render "$0.00/L".
7. **Compound fuel codes exist in lovs but not in prices.** lovs lists `E10-U91`,
   `P95-P98`, `DL-PDL`; actual price rows use only single codes (10 of 16 lovs codes
   seen: `B20 DL E10 E85 EV LPG P95 P98 PDL U91`). VIC uses different diesel codes
   (`DSL`, `PDSL`) — reconciled in `fuel_types.csv`.

## Confirmed mechanics

- **Auth flow works as documented:** `GET …/oauth/client_credential/accesstoken?grant_type=client_credentials`
  with `Authorization: $NSW_BASIC_AUTH` (full header value incl. `Basic ` prefix) → 200,
  `expires_in: 43199` (~12 h, matches §4.1).
- **Header set works:** `Authorization: Bearer`, `apikey`, `transactionid` (UUID),
  `requesttimestamp` (`dd/MM/yyyy hh:mm:ss AM`, UTC), `Content-Type: application/json;
  charset=utf-8` — all four data calls 200 on first try.
- **VIC headers work:** `x-consumer-id`, `x-transactionid`, `User-Agent` → all four
  endpoints 200.

## Counts & sizes (day 1, 2026-12-06)

| Response | Size | Rows |
|---|---|---|
| NSW prices | 1.80 MB | 3,293 stations / 10,575 price rows (3.21/station) |
| NSW lovs | 0.73 MB | 3,343 stations, 83 brands, 16 fuel types |
| VIC prices | 2.54 MB | 1,762 stations / 7,329 fuel rows (235 `isAvailable:false`) |
| VIC ref stations | 1.24 MB | 1,763 |
| VIC ref types | 730 B | 11 fuel types |
| VIC ref brands | 11 KB | 108 brands |

**Normalised site-JSON estimate (measured):** NSW ≈ 0.60 MB, VIC ≈ 0.38 MB —
comfortable for Pages + client-side filtering.

## NSW field population (prices endpoint)

`address` 100% · `brand` 100% · `code` 100% · `location` 100% (0 missing/0,0) ·
`name` 100% · `state` 100% (but always "NSW") · `brandid` 0% · `stationid` 0%.
`suburb`/`postcode` do not exist as fields — must be parsed from `address`
(`… SUBURB ST 1234`); one edge case seen (`", NSW  2358, AU"` variant).

## ACT identification rule (proposed)

`state = "ACT"` iff the station's address ends with `ACT <4-digit postcode>`
(postcodes observed: 26xx n=50, 29xx n=19 → matches ACT ranges 2600–2639,
2900–2920). Cross-check: postcode ∈ {0200–0299, 2600–2639, 2900–2920} for parsed
postcodes. Everything else in the feed is NSW.

## VIC notes

- Station id is an opaque base64 blob (fine for `vic:<id>` keying); `brandId` joins
  to reference-data brands.
- 108 brands carry a bonus `type` field (`major`/`independent`) — free filter facet.
- `updatedAt` spread across all rows: ~32 h — consistent with the documented ≥24 h
  data delay; once-daily pull is right.
- Duplicate brand name detected: two distinct ids both named "Jamieson Service
  Station" — join by `brandId`, never name.

## Hugging Face CORS (for future DuckDB-WASM trends page)

Works. `huggingface.co/.../resolve/...` → CDN: full CORS echo, **Range requests
honoured** (206 + `content-range`), preflight even allows `Authorization` (private
datasets reachable with a token — though a browser token remains out of design).
If the dataset is ever public, a WASM trends page needs zero extra infra.

## Open items / recommended addenda

1. **TAS coverage — RESOLVED 2026-12-06: descoped from v1.** TAS exists upstream
   (live consumer site; `prices/nearby` returns real TAS stations) but the bulk
   endpoints (`prices`, `prices/new`, `lovs`) exclude it and `nearby` caps at 10
   results/call — no quota-feasible bulk path. Scope is now NSW+ACT+VIC; a
   `prices/new`/nearby probe runs during remaining M0 pulls so re-scoping is a
   one-line change if the bulk feed ever provides TAS.
2. **EV zero-price handling** — exclude or mark free; decide before normalisation.
3. **Compound fuel codes** — currently unused; mapping keeps them canonical-identity.
   If they ever appear in prices, decide split vs passthrough.
4. **`suburb`/`postcode` derivation** — address-suffix parse for both sources; needs
   the edge-case rules noted above.
5. **`stations.geojson` + `first_seen`/`last_seen` semantics** — per ADDENDUM-002/001.
6. Re-pull on days 2–3; append stability deltas (counts, schemas) to this report.
