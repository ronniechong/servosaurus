# Website v1 — design (M2)

Status: **draft for owner review**. Nothing under `web/` is built until this is approved.
The built site is reviewed locally before anything deploys to Pages.

## 1. Scope

v1 = NSW, ACT and VIC (TAS descoped). Every screen reads only the published `data` branch
files; the browser never calls a fuel API.

| Need | Screen element |
|---|---|
| See stations | Map with clustered pins, coloured by price for the chosen fuel |
| Cheapest nearby | List sorted by price (or distance) for the chosen fuel |
| Filter | Fuel type (one at a time), brand (multi-select), state |
| Search | Name, brand, suburb, postcode (client-side) |
| Near me | GPS, postcode/suburb, street address; radius 2 / 5 / 10 / 25 km |
| Favourites | Star a station; stored in `localStorage` |
| Trust | "Prices as at" per state, VIC ≥24 h note, per-price quality badges, attribution footer |

## 2. Layout

Desktop (≥ 1024 px): list panel left, map right.

```
┌──────────────────────────────────────────────────────────────────────┐
│ Servosaurus   [ Search name / suburb / postcode / address      ] (◎) │
│ Fuel [U91 ▾]  Brand [All ▾]  State [NSW ACT VIC]  Radius [5 km ▾] ★  │
├──────────────────────────┬───────────────────────────────────────────┤
│ 128 stations · cheapest  │                                           │
│ ┌──────────────────────┐ │              MAP                          │
│ │ 189.9  Ampol Foo  ★  │ │      (clusters, coloured pins)            │
│ │ 1.2 km · 2 h ago     │ │                                           │
│ ├──────────────────────┤ │                                           │
│ │ 192.9  BP Bar     ☆  │ │                                           │
│ │ 2.0 km · stale ⚠     │ │                                           │
│ └──────────────────────┘ │                                           │
├──────────────────────────┴───────────────────────────────────────────┤
│ NSW/ACT prices as at 7:12 pm · VIC as at 10:11 pm yesterday (≥24 h)  │
│ Attribution · licence · not affiliated with any government           │
└──────────────────────────────────────────────────────────────────────┘
```

Mobile: full-screen map with a bottom sheet (collapsed = 3 cheapest, drag up = full list).
Tapping a pin or list row opens the station detail (desktop popup, mobile sheet — D4).

Station detail: name, brand, address, every fuel price with its "updated" time and badges,
phone and opening hours (VIC only, shown only when present), directions link
(`https://www.google.com/maps/dir/?api=1&destination=<lat>,<lon>` — a link, not an embed).

## 3. Price display rules

- Price shown as `189.9` with unit `c/L`; never rounded or adjusted.
- Pin colour: price percentile within the stations currently in view for the chosen fuel
  (green cheapest third, amber middle, red top third; grey = no price for that fuel).
- Quality badges from `flags` (contract §4.5); the price is always shown:

| Flag | Badge | Tooltip |
|---|---|---|
| `stale` | ⚠ stale | Not updated for over 30 days |
| `in_doubt` | ? check | More than 40% from this run's median for this fuel |
| `outlier` | ! unusual | Outside 80–400 c/L |
| `placeholder` | ? placeholder | Exactly 400.0 — often a placeholder |

- Flagged prices sort normally but the list offers "hide flagged" (off by default).
- VIC `is_available: false` → "Unavailable" in place of a price; sorted last.
- Stations with no price for the chosen fuel are hidden from list and map
  (includes the ~890 NSW EV-only stations, since EV is excluded in v1).

## 4. Freshness and attribution

- Header strip per state from `meta.json` `sources.*.last_success_at`, shown in the
  viewer's local time; VIC always carries "(prices ≥24 h old)".
- If a source's `status` is not `ok`, the strip says "last update failed — showing
  prices as at …".
- Border areas: when the visible list mixes NSW/ACT and VIC, a one-line note says the
  two sources update at different times.
- Footer: the exact VIC wording, FuelCheck (Transport for NSW) credit, postcode database
  credit, map/geocoder credits, data licence, and a no-endorsement line. Sources not on
  screen are still credited (one footer for the whole site).

## 5. Data loading

| File (data branch) | Size raw | Loaded |
|---|---|---|
| `meta.json` | < 2 KB | First |
| `stations.geojson` | ~1.2 MB | First (map pins) |
| `latest/{nsw,act,vic}.json` | ~1.9 / 0.05 / 1.9 MB | In parallel after meta; state toggles can skip one |
| `postcodes.json` (new, §7) | ~0.3 MB est. | On first postcode search |

Pages serves gzip/brotli, so first load is expected well under 1 MB transferred.
All filtering, search and distance (haversine) run in memory; no web workers needed at
~5,100 stations.

## 6. Stack and structure

Stack: Vite 7, React, TypeScript, Tailwind v4, shadcn/ui, MapLibre GL JS;
pnpm 10, Node 22, Vitest, ESLint 9, Prettier 3. Basemap: OpenFreeMap (style URL in config).
Geocoder: Photon behind a `Geocoder` interface, 300 ms debounce, ≥ 3 chars, AU only;
Geoapify as config-only fallback.

```
web/src/
  data/      load + types for meta, stations, latest (one module per file shape)
  domain/    filter, search, distance, sort, colour — pure functions, unit-tested
  map/       MapLibre wrapper, clustering, pins
  ui/        list, filters, detail, freshness strip, footer
  geo/       Geocoder interface, Photon impl, postcode lookup
```

## 7. Local review flow (before any Pages deploy)

1. `pnpm --dir web dev` serves the app with `/data/` proxied to a local copy of the
   `data` branch (`scripts/pull-data.sh` = `git worktree add web/public/data origin/data`).
2. Owner reviews at `http://localhost:5173`; feedback loops happen here.
3. Only after sign-off: an `aggregate-and-deploy` workflow builds `web/` with the data
   files copied in and deploys Pages.

## 8. Decisions needed from the owner

1. **Pages on a private repo:** GitHub Pages for a private repo needs a paid plan.
   Options: make the code repo public at deploy time (it is scrub-gated already), or
   pay for Pro, or host elsewhere (e.g. Cloudflare Pages free). Affects only step 7.3.
2. **Postcodes file:** add `postcodes.json` to the pipeline (refreshed rarely) or bundle
   a slimmed CSV in `web/` at build time. Proposal: bundle in `web/` (no pipeline change).
3. **Pin colour scope:** relative to stations in view (proposal) or to the whole state.
4. **Default view:** last-used fuel + location from `localStorage`, else U91 over Sydney
   with a "use my location" prompt (proposal).
5. **Hide flagged by default?** Proposal: show with badges, toggle to hide.
