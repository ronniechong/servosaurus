# servo-fetch

Fetch step of the pipeline (`docs/pipeline-contract.md` §2). Pulls raw responses from
FuelCheck (NSW + ACT) and Servo Saver (VIC), writes each body byte-for-byte, and writes a
`fetch.json` manifest next to them.

## Build

The toolchain is pinned by `rust-toolchain.toml` at the repo root.

```sh
cd pipeline/fetch
cargo build --release   # binary: target/release/servo-fetch
```

## Usage

Run from the repo root:

```sh
servo-fetch fuelcheck  --out work/raw/fuelcheck  [--with-reference]
servo-fetch servosaver --out work/raw/servosaver [--prices] [--reference]
```

| Command | Requests | Files |
|---|---|---|
| `fuelcheck` | token, `prices` | `prices.json` |
| `fuelcheck --with-reference` | token, `prices`, `lovs` (same token) | `prices.json`, `lovs.json` |
| `servosaver --prices` | prices | `prices.json` |
| `servosaver --reference` | stations, fuel types, brands | `reference-stations.json`, `reference-types.json`, `reference-brands.json` |

`servosaver` needs at least one of `--prices` / `--reference`. Every run also writes
`fetch.json` (shape in contract §2; `calls` counts every HTTP request, token call and
retries included). The token itself is never written to disk.

### Environment

| Variable | Used by | Notes |
|---|---|---|
| `NSW_API_KEY` | `fuelcheck` | Sent as `apikey` |
| `NSW_BASIC_AUTH` | `fuelcheck` | Full `Authorization` header value for the token call, incl. `Basic ` prefix |
| `VIC_CONSUMER_ID` | `servosaver` | Sent as `x-consumer-id` |
| `NSW_BASE_URL` | `fuelcheck` | Optional; defaults to the FuelCheck API host. Tests point it at a mock server |
| `VIC_BASE_URL` | `servosaver` | Optional; defaults to the Servo Saver open-data base. Tests point it at a mock server |

Credentials come from the environment only and are never printed or written to disk.
Locally, load them from the gitignored `.env` (see `.env.example`); in Actions, from
repository secrets. Development should use the mock-server tests and `fixtures/`, not
the live APIs (NSW quota: 2,500 calls/month).

### Retries

- Network errors and HTTP 5xx: exponential backoff (1 s, 2 s), at most 3 attempts.
- Servo Saver HTTP 429: wait a full 60 s, then retry (still at most 3 attempts).
- Anything else — including 403, a FuelCheck 429 and any 3xx (redirects are not followed) — fails immediately.
- Endpoints run in order and the run stops at the first failure.

### Exit codes

| Code | Meaning |
|---|---|
| `0` | All requested endpoints saved |
| `1` | An endpoint failed; earlier files may exist — later pipeline steps must not run |
| `2` | Configuration error: missing env var, malformed base URL, bad arguments, missing or unwritable `--out` |

## Tests

```sh
cd pipeline/fetch
cargo test
```

Tests run against a local scripted HTTP server (`tests/common/mod.rs`) with an injected
clock, so retry waits are asserted without real delays and no live API is ever called.
They cover the header sets, 429 → 60 s wait, 403 not retried, 5xx retried at most 3
times, exit codes 0/1/2 (library and real binary), the `fetch.json` shape and call
count, and a scan of stdout, stderr and every written file for credential values.
