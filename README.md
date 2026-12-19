# servosaurus

Making high fuel prices extinct — current petrol prices for NSW, ACT and
Victoria on a free, serverless, static site. Prices are fetched on a schedule
by GitHub Actions and published as JSON on the `data` branch; the site itself
never calls the source APIs.

**Live: https://ronniechong.com/servosaurus/**

## Data sources & attribution

- **NSW / ACT:** [FuelCheck](https://opendata.transport.nsw.gov.au/dataset/fuelcheck)
  (NSW Fair Trading) — CC BY-SA
- **VIC:** [Servo Saver](https://service.vic.gov.au) — © State of Victoria
  accessed via the Victorian Government Service Victoria Platform (CC BY 4.0)
- **Postcodes:** [Matthew Proctor's Australian postcodes database](https://matthewproctor.com/australian_postcodes)
- **Basemap & geocoding:** © OpenStreetMap contributors, OpenFreeMap, Photon

Source data is modified (fuel types normalised, some fields omitted). The
published dataset carries its own `NOTICE` file and a `licences` block in
`meta.json`; derived data is licensed CC BY-SA 4.0.

This project is not affiliated with, endorsed by, or operated by any government body.
Prices are as reported by retailers — check the pump price before paying.

## Repo layout

- `web/` — static frontend (Vite, React, React Router hash routes, TypeScript, Tailwind, MapLibre GL)
- `pipeline/` — Rust fetch CLI + DuckDB SQL: fetch → validate → normalise →
  snapshot → publish
- `config/mappings/` — versioned fuel-type and brand mapping CSVs
- `.github/workflows/` — ingest (NSW/VIC), snapshot, Pages deploy, gitleaks

See `AGENTS.md` for contributor rules and `docs/` for the data model and
pipeline operations.

## Licence

Code is MIT (see `LICENSE`). Data licences travel with the data — see the
`NOTICE` file on the `data` branch.
