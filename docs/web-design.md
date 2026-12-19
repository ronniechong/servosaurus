# Website v1 — design (M2)

Status: **approved 2026-12-13**.
The built site is reviewed locally before anything deploys to Pages.

## 1. Scope

v1 = NSW, ACT and VIC (TAS descoped). Every screen reads only the published `data` branch
files; the browser never calls a fuel API.

| Need | Screen element |
|---|---|
| See stations | Map pins (icon + price for the chosen fuel, freshness dot); clusters beyond |
| Cheapest nearby | List sorted by price (or distance) for the chosen fuel |
| Filter | Fuel type (one at a time), brand (multi-select), state |
| Search | Name, brand, suburb, postcode (client-side) |
| Near me | GPS, postcode/suburb, street address; radius 2 / 5 / 10 / 25 km |
| Map area search | "Show stations around here" re-anchors the radius to the current view |
| Favourites | Star a station in the list or the detail panel; stored in `localStorage`; bypass the radius and group on top of the list |
| Trust | "Prices as at" per state, VIC ≥24 h note, per-price quality badges, attribution modal |

## 2. Layout

The map fills the whole viewport on desktop and mobile. Panning is constrained to Australia,
with the initial view centred on Melbourne. The map's own tile/OpenStreetMap attribution
control remains visible.

A compact floating panel sits over the map at the top-left on desktop. On mobile it is a
slide-in drawer, opened from a floating toggle button (which sits beside list and info
buttons); it contains the logo, title, search, fuel/brand/state/radius/sort filters and the
locate button. The logo and title link back to the map (`#/`; also closes the drawer on
mobile). When the map view drifts from the search anchor, "Show stations around here"
appears as a floating pill at the bottom of the screen on mobile, inside the panel on desktop.

The station list is hidden by default. A list button in the floating panel toggles it:
a left drawer on desktop, or a bottom sheet on mobile. Each variant has a close button.

```
┌──────────────────────────────────────────────────────────────────────┐
│ ╭────────────────────────────╮                                       │
│ │ S Servosaurus          ☰ ⓘ │                                       │
│ │ [ Search ... ] (◎)         │                                       │
│ │ Fuel U91 · Brand · Radius  │              MAP                      │
│ ╰────────────────────────────╯      (clusters, coloured pins)        │
│                                                                      │
│ (optional list drawer)                                               │
│ NSW/ACT as at … · VIC as at …                             attribution│
└──────────────────────────────────────────────────────────────────────┘
```

Tapping a pin or list row opens the station detail (desktop popup, mobile sheet — D4).

Overlay states are hash-routed (GitHub Pages can't serve deep paths), so they are
deep-linkable and browser back/forward moves between them: `#/` map only,
`#/list` station list, `#/list/<slug>` list + selected station (desktop only — on
mobile it normalises to `#/station/<slug>` because the detail card and list sheet
share the bottom edge), `#/station/<slug>` station detail, `#/info` attribution
modal. Station keys are readable slugs derived from name+suburb
(`shell-reddy-express-coffs-harbour`; collisions get `-2`, `-3`, …) — raw source
ids still resolve. Switching stations replaces the history entry rather than
stacking, so closing the detail never walks back through previously viewed
stations. Closing an overlay returns to the previous in-app route, or to `#/`
(replacing the deep-link entry) when the URL was opened directly.

`#/trends` opens the price-trends view, gated by the Flagsmith feature flag
`servosaurus-trends`: when the flag is off — or no Flagsmith environment key was
baked into the build — the header icon stays hidden and the route redirects to
`#/`. The client-side environment key is public by design (it ships in the
bundle); it comes from the `VITE_FLAGSMITH_ENV_KEY` Actions variable in CI and
the repo-root `.env` locally.

Station detail: name, brand, address, every fuel price with its "updated" time and badges,
opening hours (VIC only, shown only when present), a favourite star toggle beside the
close button (same state as the list rows), directions link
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
- The per-state freshness text is a small always-visible chip over the map.
- Attribution, licence and no-endorsement copy lives in a modal opened by an info button in
  the floating panel. It contains the exact VIC wording, FuelCheck (Transport for NSW)
  credit, postcode database credit, map/geocoder credits, data licence, and a
  no-endorsement line. Sources not on screen are still credited.

## 5. Data loading

| File (data branch) | Size raw | Loaded |
|---|---|---|
| `meta.json` | < 2 KB | First |
| `stations.geojson` | ~1.2 MB | First (map pins) |
| `latest/{nsw,act,vic}.json` | ~1.9 / 0.05 / 1.9 MB | In parallel after meta; state toggles can skip one |
| `postcodes.json` (new, §7) | ~0.3 MB est. | On first postcode search |
| `trends/meta.json` + `state-fuel-daily.json` + `brand-fuel-weekly.json` | < ~150 KB | On opening `#/trends` |
| `trends/stations/shard-NNN.json` | < ~200 KB each (128 shards) | Lazily, per station-detail open (cached in memory) |

Pages serves gzip/brotli, so first load is expected well under 1 MB transferred.
All filtering, search and distance (haversine) run in memory; no web workers needed at
~5,100 stations.

## 6. Stack and structure

Stack: Vite 7, React, TypeScript, Tailwind v4, shadcn/ui, MapLibre GL JS;
pnpm 10, Node 22, Vitest, ESLint 9, Prettier 3. Basemap: OpenFreeMap (style URL in config).
Geocoder: Photon behind a `Geocoder` interface, 300 ms debounce, ≥ 3 chars, AU only;
Geoapify as config-only fallback.
Analytics: GoatCounter (cookieless, no PII). Pageviews are automatic; CTAs are tracked as
events via `data-goatcounter-click`/`data-goatcounter-query` attributes and `trackEvent()`
in `lib/analytics.ts`, with metadata as `?key=value` on the event path. Localhost is not
counted.

```
web/src/
  components/ list, filters, detail, modal, toolbar (PascalCase)
  data/       load + types for meta, stations, latest (one module per file shape)
  domain/     filter, search, distance, sort, colour, fuels — pure functions, unit-tested
  geo/        Geocoder interface, Photon impl, postcode lookup
  hooks/      useSiteData, usePersistedState, useLocationSearch, useMediaQuery
  lib/        analytics, location, storage, utils
  map/        MapLibre wrapper, clustering, pins
```

## 7. Local review flow (before any Pages deploy)

1. `pnpm --dir web dev` serves the app with `/data/` proxied to a local copy of the
   `data` branch (`scripts/pull-data.sh` = `git worktree add web/public/data origin/data`).
2. Owner reviews at `http://localhost:5173`; feedback loops happen here.
3. Only after sign-off: an `aggregate-and-deploy` workflow builds `web/` with the data
   files copied in and deploys Pages.

## 8. Owner decisions (2026-12-13)

1. **Hosting:** the code repo goes public when the site is ready for production; Pages
   deploys then. Until then review is local only.
2. **Postcodes:** bundle a slimmed postcode/locality CSV in `web/` at build time (no
   pipeline change).
3. **Pin colour scope:** relative to stations in view.
4. **Default view:** last-used fuel + location from `localStorage`, else a
   timezone-inferred anchor (Sydney family → Sydney, `Australia/Canberra` → Canberra)
   falling back to **U91 over Melbourne**, with a "use my location" prompt.
5. **Flagged prices:** shown with badges; a toggle hides them (off by default).

## 9. Price trends (flag `servosaurus-trends`)

Aggregates come from the `aggregate-trends` workflow (contract §9): daily state×fuel
medians with p10–p90, weekly top-brand medians, and per-station history packed into
128 `sha256(station_id) mod 128` shards.

- `#/trends` view: median line + p10–p90 band per state (Observable Plot), per-state
  legend toggles, fuel select, 30d/90d/1y/all range, and a weekly top-brands chart.
  Footer carries the CC BY-SA aggregate licence + attribution and the daily-snapshot
  caveat.
- Station detail: a tiny axis-less sparkline sits under each fuel's price, drawn from
  the station's shard (fetched on first open, held in memory).
- Missing snapshot days stay missing — series break at gaps rather than interpolate.
- Entry: chart icon next to the ⓘ button in the header / mobile toolbar; both hidden
  when the flag is off. Flag resolves asynchronously on load; until it does, a `#/trends`
  deep link simply waits, then opens or redirects.
