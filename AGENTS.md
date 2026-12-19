# AGENTS.md — servosaurus

## What this is

Free, serverless fuel-price site for NSW, ACT, Tasmania and Victoria.

- `web/` — static frontend (Vite, React, React Router hash routes, TypeScript, Tailwind, MapLibre GL) → GitHub Pages
- `pipeline/` — fetch CLI (Rust) + DuckDB SQL: fetch → validate → normalise → snapshot → publish
- `config/mappings/` — versioned CSVs: `fuel_types.csv`, `brands.csv`
- `fixtures/` — redacted API responses; regression/test inputs. Unredacted captures go in
  gitignored `scratch/` only — never commit them.
- `docs/` — technical docs (data model, pipeline ops)
- `.github/workflows/` — ingest-nsw, ingest-vic, refresh-reference, deploy-pages,
  daily-snapshot, aggregate-trends, gitleaks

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
10. **Unmapped fuel codes fail the run. Unmapped brands never fail it** — they pass through
    as the source's display name and are listed in run metadata for review. Never drop
    unmapped values silently.
11. **All prices cents/litre; all timestamps stored UTC** — local time only for display.
12. **Settled decisions are not silently changed.** If evidence says a decision is wrong,
    flag it and record the change explicitly.

## Conventions

- Conventional Commits; no co-author trailers.
- Comments explain non-obvious *why* only — no narration, no timestamps.
- Every derived fact traceable to (source, fetch timestamp).
- GitHub Actions pinned by SHA.
- gitleaks runs on every push/PR — keep it green.

## Working model (issue-driven)

Work is dispatched as GitHub issues, one milestone at a time.

- **State labels** drive dispatch: `state:ready-for-agent` → `state:in-progress` →
  `state:in-review` → `state:done`. Also `state:blocked`, `state:cancelled`.
- **Claim protocol:** when starting an issue, comment that you're claiming it and swap the
  label to `state:in-progress`. On finish: open a PR, swap to `state:in-review`.
- **Lanes:** each issue lists the paths it owns. Multiple agents work in parallel — never
  touch paths outside your lane; if overlap emerges, stop and flag it.
- **Done means verified + merged**, not "agent finished".
- Each task gets its own `but` branch named `m<N>-<slug>`.

## Commands

Run from the repo root. All local/CI checks use `fixtures/` and mock servers — never live APIs.

- Rust fetch CLI (`pipeline/fetch/`):
  - `cargo build --release --locked`
  - `cargo test`
  - `cargo fmt --check`
  - `cargo clippy --all-targets -- -D warnings`
- Pipeline SQL & shell fixture tests (DuckDB CLI 2.0.1):
  - All suites: `for t in pipeline/tests/*/test.sh; do bash "$t"; done`
  - Single suite: `bash pipeline/tests/<lane>/test.sh` (`validate`, `normalise-stations`, `normalise-prices`, `publish`, `snapshot`)
- Workflow lint: `actionlint`
- Individual pipeline steps, local fixture runs, soak checks and failure recovery: see `docs/pipeline-ops.md`.

<!-- gitbutler-agent-setup:start -->
## Version control

- Use GitButler (`but`) for version-control inspection and write operations, including status, diffs, branching, committing, pushing, and history edits.
- Assume multiple agents may be working in this repository. Do not move, amend, squash, discard, commit, push, or otherwise modify another agent's work unless the user asks.
- For commit just/only/specific changes on a new branch (selected-change requests), use the two-command fast path from the GitButler skill: `but diff`, then `but commit -b <branch> -m "message" <id> <id>`.
- For that fast path, after the commit succeeds, stop and summarize; do not run separate branch, staging, status, or diff commands unless the commit output is missing information you need.
- Use the installed GitButler skill for command recipes and syntax before guessing flags, using `--help`, or translating Git habits directly.
- Mutation commands report their result without appending workspace status. Add `--status-after` only when the next step needs resulting workspace IDs or details; otherwise do not rerun status or diff to verify success.
- Use a dedicated GitButler branch for each agent session, unless the user asks for a different branch structure. Commit only changes that belong to that session.
- Do not push or open pull requests unless the user asks — **except** when completing a
  GitHub issue task, where the working model above requires opening a PR.
- Keep commit messages and pull request descriptions succinct: explain what changed, why it changed, and any important decision.

### Amend local fixes into the right commits

- For small cleanup or follow-up fixes, amend an unpublished local commit when the change clearly belongs with that commit's intent.
- Do not create tiny fixup commits unless the user asks.
- Use GitButler to move the relevant changes into the commit where they belong.
- Ask before rewriting pushed, reviewed, shared, or ambiguous history.

### Split unrelated changes into separate commits

- If one file contains unrelated changes, split them by hunk instead of committing the whole file.
- Keep tests with the behavior they verify.
- Split generated output, docs-only edits, or mechanical cleanup into separate commits when each commit remains coherent on its own.
- If the split is ambiguous, summarize the options before committing.
<!-- gitbutler-agent-setup:end -->
