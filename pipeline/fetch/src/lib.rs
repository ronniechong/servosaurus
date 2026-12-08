//! `servo-fetch`: pulls raw responses from FuelCheck (NSW + ACT) and Servo Saver (VIC)
//! and writes them byte-for-byte plus a `fetch.json` manifest (pipeline contract §2).

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Duration;

use anyhow::{Context, Result, bail};
use chrono::{DateTime, SecondsFormat, Utc};
use clap::{Parser, Subcommand};
use reqwest::StatusCode;
use reqwest::blocking::{Client, RequestBuilder};
use serde::Serialize;

pub const EXIT_OK: i32 = 0;
pub const EXIT_FAILED: i32 = 1;
pub const EXIT_CONFIG: i32 = 2;

pub const MAX_ATTEMPTS: u32 = 3;
pub const BACKOFF_BASE: Duration = Duration::from_secs(1);
pub const RATE_LIMIT_WAIT: Duration = Duration::from_secs(60);

pub const NSW_DEFAULT_BASE_URL: &str = "https://api.onegov.nsw.gov.au";
pub const VIC_DEFAULT_BASE_URL: &str = "https://api.fuel.service.vic.gov.au/open-data/v1";
pub const USER_AGENT: &str = "servosaurus/0.1";

const NSW_TOKEN_PATH: &str = "/oauth/client_credential/accesstoken?grant_type=client_credentials";
const NSW_PRICES_PATH: &str = "/FuelPriceCheck/v2/fuel/prices";
const NSW_LOVS_PATH: &str = "/FuelCheckRefData/v2/fuel/lovs";
const VIC_PRICES_PATH: &str = "/fuel/prices";
const VIC_REFERENCE: [(&str, &str); 3] = [
    ("reference-stations", "/fuel/reference-data/stations"),
    ("reference-types", "/fuel/reference-data/fuel-types"),
    ("reference-brands", "/fuel/reference-data/brands"),
];

#[derive(Debug, Parser)]
#[command(
    name = "servo-fetch",
    version,
    about = "Fetch raw fuel-price API responses"
)]
pub struct Cli {
    #[command(subcommand)]
    pub command: Command,
}

#[derive(Debug, Clone, Subcommand)]
pub enum Command {
    /// NSW + ACT (FuelCheck): token, then prices; optionally lovs.
    Fuelcheck {
        #[arg(long)]
        out: PathBuf,
        /// Also fetch `lovs` with the same token.
        #[arg(long)]
        with_reference: bool,
    },
    /// VIC (Servo Saver): prices and/or reference data.
    Servosaver {
        #[arg(long)]
        out: PathBuf,
        #[arg(long)]
        prices: bool,
        /// Fetch reference stations, fuel types and brands.
        #[arg(long)]
        reference: bool,
    },
}

/// Time source and sleeper, injectable so retry waits are testable without real delays.
pub trait Clock {
    fn now(&self) -> DateTime<Utc>;
    fn sleep(&self, duration: Duration);
}

pub struct SystemClock;

impl Clock for SystemClock {
    fn now(&self) -> DateTime<Utc> {
        Utc::now()
    }
    fn sleep(&self, duration: Duration) {
        std::thread::sleep(duration);
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Source {
    Fuelcheck,
    Servosaver,
}

impl Source {
    fn name(self) -> &'static str {
        match self {
            Source::Fuelcheck => "fuelcheck",
            Source::Servosaver => "servosaver",
        }
    }
}

#[derive(Debug, Serialize)]
struct Manifest {
    source: &'static str,
    fetched_at: String,
    calls: u32,
    endpoints: Vec<EndpointRecord>,
}

#[derive(Debug, Serialize)]
struct EndpointRecord {
    name: String,
    file: String,
    status: u16,
    bytes: usize,
    attempts: u32,
    fetched_at: String,
}

/// Runs one subcommand and returns the process exit code (contract §2).
/// `env` is the only source of credentials; `log` receives progress and errors and never
/// sees credential values.
pub fn run(
    command: &Command,
    env: &dyn Fn(&str) -> Option<String>,
    clock: &dyn Clock,
    log: &mut dyn Write,
) -> i32 {
    let job = match Job::configure(command, env) {
        Ok(job) => job,
        Err(err) => {
            let _ = writeln!(log, "error: {err:#}");
            return EXIT_CONFIG;
        }
    };
    if let Err(err) = fs::create_dir_all(&job.out) {
        let _ = writeln!(log, "error: cannot create output directory: {err}");
        return EXIT_CONFIG;
    }
    // Fail before spending quota if the output directory exists but is not writable.
    if let Err(err) = probe_writable(&job.out) {
        let _ = writeln!(log, "error: output directory is not writable: {err}");
        return EXIT_CONFIG;
    }
    // Redirects are not followed: each hop would be an uncounted call, and neither API
    // documents one.
    let client = match Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(30))
        .timeout(Duration::from_secs(120))
        .build()
    {
        Ok(client) => client,
        Err(err) => {
            let _ = writeln!(
                log,
                "error: cannot build HTTP client: {}",
                err.without_url()
            );
            return EXIT_FAILED;
        }
    };

    let mut fetcher = Fetcher {
        client,
        clock,
        source: job.source,
        calls: 0,
        endpoints: Vec::new(),
        out: job.out.clone(),
    };
    let started_at = clock.now();
    let outcome = match &job.creds {
        Creds::Fuelcheck {
            api_key,
            basic_auth,
        } => fetch_fuelcheck(
            &mut fetcher,
            &job.base_url,
            api_key,
            basic_auth,
            job.with_reference,
            log,
        ),
        Creds::Servosaver { consumer_id } => fetch_servosaver(
            &mut fetcher,
            &job.base_url,
            consumer_id,
            job.prices,
            job.reference,
            log,
        ),
    };

    let manifest = Manifest {
        source: job.source.name(),
        fetched_at: iso(started_at),
        calls: fetcher.calls,
        endpoints: fetcher.endpoints,
    };
    let manifest_written = write_manifest(&job.out, &manifest);

    match (outcome, manifest_written) {
        (Ok(()), Ok(())) => EXIT_OK,
        (Err(err), _) | (Ok(()), Err(err)) => {
            let _ = writeln!(log, "error: {err:#}");
            EXIT_FAILED
        }
    }
}

enum Creds {
    Fuelcheck { api_key: String, basic_auth: String },
    Servosaver { consumer_id: String },
}

struct Job {
    source: Source,
    out: PathBuf,
    base_url: String,
    creds: Creds,
    with_reference: bool,
    prices: bool,
    reference: bool,
}

impl Job {
    fn configure(command: &Command, env: &dyn Fn(&str) -> Option<String>) -> Result<Job> {
        let required = |key: &str| -> Result<String> {
            match env(key) {
                Some(value) if !value.trim().is_empty() => Ok(value),
                _ => bail!("missing environment variable {key}"),
            }
        };
        let base = |key: &str, default: &str| -> Result<String> {
            let url = env(key)
                .filter(|v| !v.trim().is_empty())
                .unwrap_or_else(|| default.to_string())
                .trim_end_matches('/')
                .to_string();
            match reqwest::Url::parse(&url) {
                Ok(parsed) if matches!(parsed.scheme(), "http" | "https") => Ok(url),
                _ => bail!("{key} is not a valid http(s) URL"),
            }
        };
        match command {
            Command::Fuelcheck {
                out,
                with_reference,
            } => Ok(Job {
                source: Source::Fuelcheck,
                out: out.clone(),
                base_url: base("NSW_BASE_URL", NSW_DEFAULT_BASE_URL)?,
                creds: Creds::Fuelcheck {
                    api_key: required("NSW_API_KEY")?,
                    basic_auth: required("NSW_BASIC_AUTH")?,
                },
                with_reference: *with_reference,
                prices: true,
                reference: false,
            }),
            Command::Servosaver {
                out,
                prices,
                reference,
            } => {
                if !prices && !reference {
                    bail!("servosaver needs --prices and/or --reference");
                }
                Ok(Job {
                    source: Source::Servosaver,
                    out: out.clone(),
                    base_url: base("VIC_BASE_URL", VIC_DEFAULT_BASE_URL)?,
                    creds: Creds::Servosaver {
                        consumer_id: required("VIC_CONSUMER_ID")?,
                    },
                    with_reference: false,
                    prices: *prices,
                    reference: *reference,
                })
            }
        }
    }
}

struct Fetcher<'a> {
    client: Client,
    clock: &'a dyn Clock,
    source: Source,
    calls: u32,
    endpoints: Vec<EndpointRecord>,
    out: PathBuf,
}

struct Response {
    status: StatusCode,
    body: Vec<u8>,
    attempts: u32,
    fetched_at: DateTime<Utc>,
}

impl Fetcher<'_> {
    /// Sends a request with the contract's retry rules: network errors and 5xx back off
    /// exponentially; a Servo Saver 429 waits a full minute; anything else (403 included)
    /// is final. Every request, retries included, counts towards `calls`.
    fn send(
        &mut self,
        name: &str,
        build: &dyn Fn(&Client, DateTime<Utc>) -> RequestBuilder,
    ) -> Result<Response> {
        for attempt in 1..=MAX_ATTEMPTS {
            self.calls += 1;
            let fetched_at = self.clock.now();
            let last = attempt == MAX_ATTEMPTS;
            let wait = match build(&self.client, fetched_at).send() {
                Ok(resp) => {
                    let status = resp.status();
                    if status.is_success() {
                        match resp.bytes() {
                            Ok(body) => {
                                return Ok(Response {
                                    status,
                                    body: body.to_vec(),
                                    attempts: attempt,
                                    fetched_at,
                                });
                            }
                            Err(_) if !last => backoff(attempt),
                            Err(err) => bail!(
                                "{name}: reading body failed after {attempt} attempts: {}",
                                err.without_url()
                            ),
                        }
                    } else if status.is_server_error() && !last {
                        backoff(attempt)
                    } else if status == StatusCode::TOO_MANY_REQUESTS
                        && self.source == Source::Servosaver
                        && !last
                    {
                        RATE_LIMIT_WAIT
                    } else {
                        bail!(
                            "{name}: HTTP {} after {attempt} attempt(s)",
                            status.as_u16()
                        );
                    }
                }
                Err(_) if !last => backoff(attempt),
                Err(err) => bail!(
                    "{name}: request failed after {attempt} attempts: {}",
                    err.without_url()
                ),
            };
            self.clock.sleep(wait);
        }
        unreachable!("loop returns on the last attempt")
    }

    fn save(&mut self, name: &str, resp: Response, log: &mut dyn Write) -> Result<()> {
        let file = format!("{name}.json");
        fs::write(self.out.join(&file), &resp.body).with_context(|| format!("writing {file}"))?;
        let _ = writeln!(
            log,
            "{} {name}: saved {file} (HTTP {}, {} bytes, {} attempt(s))",
            self.source.name(),
            resp.status.as_u16(),
            resp.body.len(),
            resp.attempts
        );
        self.endpoints.push(EndpointRecord {
            name: name.to_string(),
            file,
            status: resp.status.as_u16(),
            bytes: resp.body.len(),
            attempts: resp.attempts,
            fetched_at: iso(resp.fetched_at),
        });
        Ok(())
    }
}

fn backoff(attempt: u32) -> Duration {
    BACKOFF_BASE * 2u32.pow(attempt - 1)
}

fn fetch_fuelcheck(
    f: &mut Fetcher,
    base: &str,
    api_key: &str,
    basic_auth: &str,
    with_reference: bool,
    log: &mut dyn Write,
) -> Result<()> {
    let token_url = format!("{base}{NSW_TOKEN_PATH}");
    let token_resp = f.send("token", &|c, _| {
        c.get(&token_url).header("Authorization", basic_auth)
    })?;
    let token = parse_token(&token_resp.body)?;

    let mut endpoints = vec![("prices", NSW_PRICES_PATH)];
    if with_reference {
        endpoints.push(("lovs", NSW_LOVS_PATH));
    }
    for (name, path) in endpoints {
        let url = format!("{base}{path}");
        let resp = f.send(name, &|c, now| {
            c.get(&url)
                .header("Authorization", format!("Bearer {token}"))
                .header("apikey", api_key)
                .header("transactionid", uuid::Uuid::new_v4().to_string())
                .header("requesttimestamp", nsw_request_timestamp(now))
                .header("Content-Type", "application/json; charset=utf-8")
        })?;
        f.save(name, resp, log)?;
    }
    Ok(())
}

fn parse_token(body: &[u8]) -> Result<String> {
    let value: serde_json::Value =
        serde_json::from_slice(body).map_err(|_| anyhow::anyhow!("token: response is not JSON"))?;
    match value.get("access_token").and_then(|t| t.as_str()) {
        Some(token) if !token.is_empty() => Ok(token.to_string()),
        _ => bail!("token: response has no access_token"),
    }
}

fn fetch_servosaver(
    f: &mut Fetcher,
    base: &str,
    consumer_id: &str,
    prices: bool,
    reference: bool,
    log: &mut dyn Write,
) -> Result<()> {
    let mut endpoints = Vec::new();
    if prices {
        endpoints.push(("prices", VIC_PRICES_PATH));
    }
    if reference {
        endpoints.extend(VIC_REFERENCE);
    }
    for (name, path) in endpoints {
        let url = format!("{base}{path}");
        let resp = f.send(name, &|c, _| {
            c.get(&url)
                .header("x-consumer-id", consumer_id)
                .header("x-transactionid", uuid::Uuid::new_v4().to_string())
                .header("User-Agent", USER_AGENT)
        })?;
        f.save(name, resp, log)?;
    }
    Ok(())
}

/// FuelCheck's `requesttimestamp`: `dd/MM/yyyy hh:mm:ss AM`, UTC.
pub fn nsw_request_timestamp(now: DateTime<Utc>) -> String {
    now.format("%d/%m/%Y %I:%M:%S %p").to_string()
}

fn iso(t: DateTime<Utc>) -> String {
    t.to_rfc3339_opts(SecondsFormat::Secs, true)
}

fn probe_writable(out: &Path) -> std::io::Result<()> {
    let probe = out.join(format!(".servo-fetch-probe-{}", uuid::Uuid::new_v4()));
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&probe)?;
    fs::remove_file(&probe)
}

fn write_manifest(out: &Path, manifest: &Manifest) -> Result<()> {
    let mut json = serde_json::to_vec_pretty(manifest)?;
    json.push(b'\n');
    fs::write(out.join("fetch.json"), json).context("writing fetch.json")
}
