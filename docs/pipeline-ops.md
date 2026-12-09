# Pipeline operations (M1)

Operational runbook for running the pipeline locally from `fixtures/`, verifying the
14-day M1 soak, inspecting data quality, and recovering from common failures.

Schemas, schedules and pinned tool versions live in `docs/pipeline-contract.md` (DuckDB
CLI `2.0.1`, `hf` CLI `2.5.0`, Rust toolchain pinned in `rust-toolchain.toml`).

## 1. Running the pipeline locally (fixtures only)

Local development uses `fixtures/` and the mock-server tests — **never** the live NSW or
VIC APIs (NSW free-plan quota is 2,500 calls/month; VIC rate limit is 10 requests/60 s).

Run all commands from the repository root. Required tools: `duckdb` (2.0.1), `jq`,
`cargo` (pinned via `rust-toolchain.toml`), `gh` (for Actions inspection), and
`huggingface_hub==2.5.0` (for inspecting Hugging Face snapshots).

### Build and test `servo-fetch`

```bash
(cd pipeline/fetch && cargo build --release --locked)
(cd pipeline/fetch && cargo fmt --check)
(cd pipeline/fetch && cargo clippy --all-targets -- -D warnings)
(cd pipeline/fetch && cargo test)
```

`cargo test` runs against a local scripted HTTP server with an injected clock — no live
requests are made.

### Run validate → normalise → publish → snapshot on fixtures

1. Stage the saved day-2 fixtures into `work/raw/` and synthesise `fetch.json`:

```bash
rm -rf work
mkdir -p work/raw/fuelcheck work/raw/servosaver \
         work/norm/fuelcheck work/norm/servosaver \
         work/site/stations work/site/latest

day2=2026-12-06T1854Z
cp "fixtures/nsw-prices-$day2.json"                 work/raw/fuelcheck/prices.json
cp "fixtures/nsw-lovs-$day2.json"                   work/raw/fuelcheck/lovs.json
cp "fixtures/vic-prices-$day2.json"                 work/raw/servosaver/prices.json
cp "fixtures/vic-reference-data-stations-$day2.json" work/raw/servosaver/reference-stations.json
cp "fixtures/vic-reference-data-types-$day2.json"    work/raw/servosaver/reference-types.json
cp "fixtures/vic-reference-data-brands-$day2.json"   work/raw/servosaver/reference-brands.json

for src in fuelcheck servosaver; do
  printf '{"source":"%s","fetched_at":"2026-12-06T18:54:00Z","calls":2,"endpoints":[]}\n' "$src" \
    > "work/raw/$src/fetch.json"
done
```

2. Validate (exits non-zero on the first failing check):

```bash
duckdb -bail -c ".read pipeline/sql/validate/fuelcheck.sql"
duckdb -bail -c ".read pipeline/sql/validate/servosaver.sql"
```

3. Normalise (stations first, then prices):

```bash
duckdb -bail -c ".read pipeline/sql/normalise/fuelcheck_stations.sql"
duckdb -bail -c ".read pipeline/sql/normalise/fuelcheck_prices.sql"
duckdb -bail -c ".read pipeline/sql/normalise/servosaver_stations.sql"
duckdb -bail -c ".read pipeline/sql/normalise/servosaver_prices.sql"
```

4. Publish to a throwaway local bare remote (never commit to or push the real `data`
   branch by hand):

```bash
tmp_remote=$(mktemp -d)/remote.git
git init -q --bare "$tmp_remote"
PUBLISH_REMOTE="$tmp_remote" pipeline/publish/publish.sh fuelcheck
PUBLISH_REMOTE="$tmp_remote" pipeline/publish/publish.sh servosaver
git --git-dir="$tmp_remote" show refs/heads/data:meta.json | jq .
```

5. Build a daily snapshot from that throwaway `data` branch:

```bash
git clone --depth 1 --branch data "$tmp_remote" work/data
rel=$(SNAPSHOT_NOW=2026-12-07T01:30:00Z pipeline/sql/snapshot/snapshot.sh)
echo "work/snapshot/$rel"
duckdb -c "SELECT count(*) AS rows, min(snapshot_date) AS day FROM read_parquet('work/snapshot/$rel', hive_partitioning = false);"
```

### Run the full test suite

```bash
(cd pipeline/fetch && cargo test)
for t in pipeline/tests/*/test.sh; do bash "$t"; done
actionlint
```

Each `pipeline/tests/*/test.sh` runs in its own temporary directory and does not modify
`work/` in the checkout.

## 2. Scheduled workflows and alerting

| Workflow | Schedule (UTC) | Expected API calls | Output |
|---|---|---|---|
| `ingest-nsw.yml` | `0 20,7 * * *` and `0 1 * * *` | 2 (3 on `01:00` with `lovs`) | `data` branch (`latest/{nsw,act}.json`, `stations/fuelcheck.geojson`, `meta/fuelcheck.json`, merged `stations.geojson` + `meta.json`) |
| `ingest-vic.yml` | `0 23 * * *` | 1 (4 on reference cache miss) | `data` branch (`latest/vic.json`, `stations/servosaver.geojson`, `meta/servosaver.json`, merged `stations.geojson` + `meta.json`) |
| `refresh-reference.yml` | `30 23 * * *` | 3 (VIC reference) | Actions cache (`servosaver-reference-*`) + 90-day raw artifact |
| `daily-snapshot.yml` | `30 1 * * *` | 0 | Private HF dataset (`HF_DATASET` repo variable): `snapshots/year=YYYY/month=MM/YYYY-MM-DD.parquet` |

**Slack alerting:** Workflow failure notifications are delivered by the GitHub Slack app
subscription configured on the repository (no custom Slack webhook or workflow code).
Verify during the deliberately broken run (§3.4) that a failure posts to the subscribed
channel.

## 3. 14-day M1 soak checklist

The 14-day soak starts from the first live scheduled runs and verifies all four M1
acceptance criteria:

- [ ] **Criterion 1 — 14 days of green scheduled runs + alerting:** `ingest-nsw`,
  `ingest-vic`, `refresh-reference` and `daily-snapshot` run on schedule for 14 days with
  no silent failures; weekly `gh run list` reviews completed (§3.1); Slack failure alert
  confirmed (§3.4).
- [ ] **Criterion 2 — NSW quota within budget:** projected monthly spend stays `< 250`
  calls/month (baseline `(2 × 3 + 1) × 31 = 217`), verified via `meta.json`, step
  summaries and `fetch.json` (§3.2).
- [ ] **Criterion 3 — Failed runs leave `data` untouched:** proven once via a live
  `break_validation=true` dispatch (§3.4).
- [ ] **Criterion 4 — Daily Parquet snapshots accurate, rollover-safe and idempotent:**
  one dated Parquet per Sydney day in the private Hugging Face dataset (`HF_DATASET`),
  UTC-midnight rollover verified (§3.3), and re-running on identical `latest/*.json`
  produces a byte-identical Parquet with no duplicate rows (§3.5).

### 3.1 Weekly `gh run list` review

Run once a week during the soak (days 7 and 14) from a checkout of the repository:

```bash
for wf in ingest-nsw.yml ingest-vic.yml refresh-reference.yml daily-snapshot.yml; do
  echo "=== $wf ==="
  gh run list --workflow "$wf" --limit 25
done
```

List any non-success runs across all workflows:

```bash
gh run list --limit 100 \
  --json workflowName,conclusion,createdAt,databaseId,event \
  --jq '.[] | select(.conclusion != "success" and .conclusion != null)'
```

For any failed run, inspect the failing step log and download the raw artifact (retained
90 days) if needed:

```bash
gh run view <run-id> --log-failed
gh run download <run-id> -n "raw-fuelcheck-<run-id>-1"   # or raw-servosaver-*, raw-servosaver-reference-*
```

Also spot-check a recent `ingest-vic` run summary in GitHub Actions to confirm
`Reference brands: cached (...)`. If it says `fetched this run (no usable cache)` on
consecutive days, inspect `refresh-reference.yml`.

### 3.2 NSW quota check (must stay < 250 calls/month)

Baseline projection (contract §8): 2 calls at `20:00 UTC` + 3 calls at `01:00 UTC`
(`--with-reference`) + 2 calls at `07:00 UTC` = 7 calls/day → **217 calls/month**
(31-day month), well under the 250 M1 target and 2,500 free-plan cap.

Check `meta.json` on the `data` branch without checking out `data`:

```bash
git fetch origin data
git show origin/data:meta.json | jq '.sources.fuelcheck | {
  last_success_at,
  calls_this_run,
  calls_month_to_date,
  calls_month_estimate
}'
```

- **Pass:** `calls_month_estimate < 250` and `calls_this_run` is `2` (or `3` on the
  `01:00 UTC` run).
- **Per-run call counts:** Each `ingest-nsw` run writes `NSW calls this run: <N>
  (contract §8 expects 2|3)` and the per-endpoint table (`status`, `attempts`, `bytes`)
  to its GitHub Actions step summary, and emits a `::warning::` annotation whenever
  retries push `calls` above expected. The exact manifest is also stored in the run's
  `raw-fuelcheck-<run-id>-<attempt>` artifact at `raw/fuelcheck/fetch.json`.
- **Failed runs still spend quota:** `meta.json` only updates on a successful publish.
  If any `ingest-nsw` run failed after calling the API, download its `fetch.json`
  (`jq '.calls'`) and add those calls to `calls_month_to_date` when checking actual
  monthly usage.

### 3.3 UTC-midnight rollover check

Check both rollover boundaries during the soak:

1. **Daily snapshot date (`Australia/Sydney` vs UTC):**
   `daily-snapshot.yml` runs at `01:30 UTC` (12:30 AEDT / 11:30 AEST). Verify each run's
   uploaded path matches the Sydney date (`snapshots/year=YYYY/month=MM/YYYY-MM-DD.parquet`)
   with one file per day and no gaps or duplicates:

   ```bash
   gh run list --workflow daily-snapshot.yml --limit 14
   ```

   Inspect the private Hugging Face dataset file list (requires `HF_TOKEN` in the
   environment and `huggingface_hub==2.5.0`):

   ```bash
   HF_DATASET=$(gh variable get HF_DATASET)
   hf datasets info "$HF_DATASET" --expand private --json | jq '{id, private}'
   python3 -c '
   import os
   from huggingface_hub import HfApi
   files = sorted(f for f in HfApi().list_repo_files(os.environ["HF_DATASET"], repo_type="dataset") if f.startswith("snapshots/"))
   print("\n".join(files))
   '
   ```

   Verify local rollover logic across UTC midnight, Sydney midnight (AEDT and AEST), and
   year boundaries with `bash pipeline/tests/snapshot/test.sh`.

2. **Ingest timestamps and `meta.json` UTC month rollover:**
   Confirm `20:00 UTC` (NSW) and `23:00 UTC` (VIC) runs publish valid UTC `Z` timestamps
   in `latest/*.json` and `meta.json`:

   ```bash
   git fetch origin data
   for st in nsw act vic; do
     printf "%s: " "$st"
     git show "origin/data:latest/$st.json" | jq -r '.fetched_at'
   done
   ```

   When the soak crosses a UTC month boundary (1st of the month), verify that
   `calls_month_to_date` resets to `calls_this_run` on the first publish of the new UTC
   month:

   ```bash
   git show origin/data:meta.json \
     | jq '.sources | map_values({last_attempt_at, calls_this_run, calls_month_to_date, calls_month_estimate})'
   ```

### 3.4 Deliberately broken live run (`break_validation`) and Slack check

Run **once** during the soak to prove that a validation failure leaves the `data` branch
untouched and triggers a Slack alert. Use `ingest-vic.yml` to avoid spending NSW quota
(or `ingest-nsw.yml`, which spends 2 NSW calls).

1. Record the current `data` branch commit SHA:

   ```bash
   before_sha=$(git ls-remote origin refs/heads/data | awk '{print $1}')
   echo "before_sha=$before_sha"
   ```

2. Dispatch one run with `break_validation=true`:

   ```bash
   gh workflow run ingest-vic.yml -f break_validation=true
   ```

   This fetches normally, uploads the raw artifact, then replaces `prices.json` with `{}`
   immediately before `Validate`.

3. Watch the run finish (`gh run list --workflow ingest-vic.yml --limit 3`) and verify:
   - The `ingest` job **fails** at `Validate` with
     `top_level_keys: missing or not an array: fuelPriceDetails` (or `stations, prices`
     for `ingest-nsw`).
   - The `publish` job is **skipped**.
   - The `data` branch SHA is unchanged:

     ```bash
     after_sha=$(git ls-remote origin refs/heads/data | awk '{print $1}')
     test "$before_sha" = "$after_sha" && echo "OK: data branch untouched ($after_sha)"
     ```

   - **Slack:** Confirm the GitHub Slack app posted a failure notification for this run
     in the subscribed channel.

### 3.5 Snapshot re-run byte-identical check

Verify against the live `data` branch locally (0 API calls, no HF upload) that re-running
snapshot generation on identical `latest/*.json` produces a byte-identical Parquet file
with no duplicate rows:

```bash
rm -rf work/data work/snapshot
git clone --depth 1 --branch data "$(git remote get-url origin)" work/data

now=$(date -u +%Y-%m-%dT%H:%M:%SZ)
rel1=$(SNAPSHOT_NOW="$now" pipeline/sql/snapshot/snapshot.sh)
sha1=$(sha256sum "work/snapshot/$rel1" | awk '{print $1}')

rel2=$(SNAPSHOT_NOW="$now" pipeline/sql/snapshot/snapshot.sh)
sha2=$(sha256sum "work/snapshot/$rel2" | awk '{print $1}')

test "$rel1" = "$rel2" && test "$sha1" = "$sha2" && echo "OK: byte-identical ($sha1)"

duckdb -c "
  SELECT
    count(*) AS rows,
    count(DISTINCT (snapshot_date, station_id, fuel_type)) AS unique_keys,
    string_agg(DISTINCT state, ',' ORDER BY state) AS states
  FROM read_parquet('work/snapshot/$rel1', hive_partitioning = false);
"
```

- **Pass:** `rel1 == rel2`, `sha1 == sha2`, `rows == unique_keys`, and `states` is
  `ACT,NSW,VIC`.
- Optionally verify end-to-end against Hugging Face by dispatching
  `gh workflow run daily-snapshot.yml` **once in the window between the scheduled
  `01:30 UTC` snapshot and the `07:00 UTC` `ingest-nsw` run** (while `data` is unchanged)
  and confirming it writes the same dated Parquet path with no content diff. Do not
  dispatch after a later ingest on the same Sydney day, or it will overwrite that day's
  scheduled midday capture with newer prices.

## 4. Reading `flag_counts` and `unmapped_brands`

Inspect both fields from `origin/data:meta.json`:

```bash
git fetch origin data
git show origin/data:meta.json | jq '.sources | map_values({
  station_count,
  price_rows,
  excluded_ev_rows,
  outlier_rows,
  flag_counts,
  unmapped_brands
})'
```

### `flag_counts`

Price quality flags (contract §4.5) annotate suspicious prices without dropping or
modifying rows:

| Flag | Rule | What a sudden spike means |
|---|---|---|
| `outlier` | `price_cpl < 80.0` or `price_cpl > 400.0` (matches `outlier_rows`) | Upstream unit change (e.g. dollars vs cents) or corrupt feed |
| `stale` | `price_updated_at < fetched_at - INTERVAL 30 DAY` | Upstream stopped updating stations or old closed sites remain listed |
| `in_doubt` | `abs(price_cpl - median) / median > 0.4` per `(source, fuel_type)` | Misentered station prices or distorted fuel-type median |
| `placeholder` | `price_cpl = 400.0` | Stations reporting sentinel/placeholder prices |

Sample flagged rows from the latest published JSON:

```bash
git show origin/data:latest/nsw.json | jq '[
  .stations[] | . as $s | .prices[]
  | select(.flags | length > 0)
  | {station_id: $s.station_id, brand: $s.brand, fuel_type, price_cpl, flags, price_updated_at}
] | .[:20]'
```

### `unmapped_brands`

Unmapped brands never fail a run (contract §4.3); they pass through using the source
display name and are listed in `meta.json` for review.

To map a newly reported brand:

1. For `fuelcheck`, `source_key` is the exact string in `unmapped_brands`. For
   `servosaver`, `unmapped_brands` already contains the VIC `brandId` (`source_key`); look
   up its display name in `reference-brands.json` inside the latest
   `raw-servosaver-reference-*` artifact to pick `canonical_brand`.
2. Add a row to `config/mappings/brands.csv` (`source,source_key,canonical_brand,note`).
3. Verify with `bash pipeline/tests/normalise-stations/test.sh` and open a PR.

## 5. Recovering from common failures

### VIC 429 (rate limited)

- **Cause:** Servo Saver allows 10 requests per 60 s. `servo-fetch` waits a full 60 s and
  retries up to 3 attempts automatically. Exhausting retries usually means two workflows
  (`ingest-vic` and `refresh-reference`) or a manual dispatch overlapped within 60 s.
- **Recovery:** Wait at least 60 s, check no other VIC workflow is running
  (`gh run list --workflow ingest-vic.yml --limit 5`), then re-run once:
  `gh workflow run ingest-vic.yml` (or `refresh-reference.yml`).

### VIC 403 (forbidden)

- **Cause:** `servo-fetch` **never retries 403** and exits `1` immediately. Common causes
  are an invalid/revoked `VIC_CONSUMER_ID` secret or an upstream access/header change.
- **Recovery:**
  1. Check `gh run view <run-id> --log-failed` to see which endpoint returned 403.
  2. Do **not** loop retries against a 403.
  3. Verify or rotate the `VIC_CONSUMER_ID` repository secret in GitHub Actions settings.
  4. Once resolved, run a single `gh workflow run ingest-vic.yml` to verify.

### NSW token failure

- **Cause:** `servo-fetch` calls the FuelCheck OAuth endpoint first using `NSW_BASIC_AUTH`
  (full `Basic <base64(key:secret)>` header). Failures appear as
  `token: HTTP 401/403/5xx` or `token: response has no access_token`.
- **Recovery:**
  - **5xx or network error:** `servo-fetch` already retried up to 3 times (1 s, 2 s
    backoff). Let the next scheduled run recover to avoid burning extra quota.
  - **401 or 403 (not retried):** Verify `NSW_BASIC_AUTH` (must include the `Basic `
    prefix) and `NSW_API_KEY` in repository secrets, and confirm the API subscription is
    active. Update the secret if needed, then verify with one
    `gh workflow run ingest-nsw.yml` (2 calls).
  - Remember every token request counts toward the monthly NSW quota.

### `data`-branch lease conflict

- **Cause:** `publish.sh` pushes to `data` with
  `--force-with-lease="refs/heads/data:$prev_sha"`. Normal runs are serialised by the
  `data-branch` concurrency group (`cancel-in-progress: false`), so a lease conflict
  means another commit landed on `data` between fetch and push.
- **Recovery:**
  1. Do **not** commit to or force-push `data` by hand.
  2. Re-run only the failed `publish` job: `gh run rerun <run-id> --failed`. The
     `site-<source>` artifact is retained for 1 day, so this re-reads the current `data`
     branch and publishes cleanly with **0** API calls.
  3. If the artifact has expired (> 1 day), wait for the next scheduled run (or dispatch
     the workflow once).

### Validation failure (unmapped fuel code or out-of-range counts)

- **Cause:** `duckdb -bail` stopped before normalise/publish; `data` still serves the
  last good run.
- **Recovery:**
  1. Read the error from `gh run view <run-id> --log-failed` and download
     `raw-<source>-<run-id>-1` to inspect the raw payload.
  2. If `fuel_codes` failed on a genuinely new upstream fuel code, add it to
     `config/mappings/fuel_types.csv`, run `for t in pipeline/tests/*/test.sh; do bash "$t"; done`,
     and open a PR.
  3. If `station_count` or `top_level_keys` failed due to a transient upstream outage,
     no code change is needed — wait for the next scheduled run.

### Daily snapshot / Hugging Face upload failure

- **Cause:** Missing `HF_TOKEN` secret or `HF_DATASET` repo variable, dataset not marked
  private (the workflow refuses to upload to a public or missing dataset), or a transient
  Hugging Face error.
- **Recovery:**
  1. Check `gh run view <run-id> --log-failed`.
  2. Confirm `HF_TOKEN` (secret), `HF_DATASET` (repo variable), and that the dataset
     exists and is private on Hugging Face.
  3. Re-run `gh workflow run daily-snapshot.yml` (0 fuel API calls; idempotent for the
     same Sydney day).
