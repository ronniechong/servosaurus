# AGENTS.md — servosaurus

## What this is

Free, serverless fuel-price site for NSW, ACT, Tasmania and Victoria.

- `web/` — static frontend (Vite, React, TypeScript, Tailwind, MapLibre GL) → GitHub Pages
- `pipeline/` — fetch CLI (Rust) + DuckDB SQL: fetch → validate → normalise → snapshot → publish
- `config/mappings/` — versioned CSVs: `fuel_types.csv`, `brands.csv`
- `fixtures/` — redacted API responses; regression/test inputs. Unredacted captures go in
  gitignored `scratch/` only — never commit them.
- `docs/` — technical docs (data model, pipeline ops)
- `.github/workflows/` — ingest-nsw, ingest-vic, refresh-reference, aggregate-and-deploy,
  daily-snapshot, gitleaks

Daily history lives in a private Hugging Face dataset (Parquet snapshots), not in this repo.

## Non-negotiable rules

1. **No secrets in this repo.** Credentials live in GitHub Actions secrets or a local
   gitignored `.env` (see `.env.example`). Never log them; redact auth headers in anything saved.
2. **The browser never calls the fuel APIs.** Data is pulled on a schedule and published as
   JSON on the `data` branch; all filtering happens client-side.
3. **Free services only.** If something would require payment, stop and flag it.
4. **NSW FuelCheck quota:** 2,500 calls/month on the free plan. Development uses the sandbox
   (no account, 5 calls/min) and saved fixtures — not the live API.
5. **VIC Servo Saver:** 10 requests per 60s; on 429 wait a full 60s before retrying; never
   retry a 403.
6. **Never imply government endorsement.** No government logos or official-looking branding.
7. **Attribution wherever data renders** (site footer + dataset card):
   - VIC (exact wording): "© State of Victoria accessed via the Victorian Government
     Service Victoria Platform"
   - NSW/ACT/TAS: credit FuelCheck (Transport for NSW)
   - Postcodes: Matthew Proctor's Australian postcodes database
   - Basemap/geocoding: © OpenStreetMap contributors + tile provider credit
8. **Never invent data.** Every displayed number traces to a source field or a deterministic
   computation; unknown → shown as unknown.
9. **The `data` branch is machine-owned.** Orphan branch, one commit per run, force-pushed.
   Never commit to it by hand; only the publish workflow writes it.
10. **Unmapped fuel codes/brands fail the run.** Never drop unmapped values silently.
11. **All prices cents/litre; all timestamps stored UTC** — local time only for display.
12. **Settled decisions are not silently changed.** If evidence says a decision is wrong,
    flag it and record the change explicitly.

## Conventions

- Conventional Commits; no co-author trailers.
- Comments explain non-obvious *why* only — no narration, no timestamps.
- Every derived fact traceable to (source, fetch timestamp).
- GitHub Actions pinned by SHA.
- gitleaks runs on every push/PR — keep it green.

## Commands

Filled in as components land. M0 uses the `duckdb` CLI over `fixtures/` only — no Rust,
no app code.
