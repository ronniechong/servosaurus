mod common;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

use common::*;
use serde_json::Value;
use servo_fetch::{Command, EXIT_CONFIG, EXIT_FAILED, EXIT_OK, nsw_request_timestamp, run};

struct Outcome {
    code: i32,
    log: String,
    clock: FakeClock,
    _dir: tempfile::TempDir,
    out: PathBuf,
}

impl Outcome {
    fn manifest(&self) -> Value {
        let bytes = std::fs::read(self.out.join("fetch.json")).expect("fetch.json written");
        serde_json::from_slice(&bytes).unwrap()
    }
    fn endpoint(&self, name: &str) -> Value {
        self.manifest()["endpoints"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["name"] == name)
            .unwrap_or_else(|| panic!("no endpoint {name}"))
            .clone()
    }
}

fn run_with(env: HashMap<String, String>, make: impl FnOnce(PathBuf) -> Command) -> Outcome {
    let dir = tempfile::tempdir().unwrap();
    let out = dir.path().join("raw");
    let command = make(out.clone());
    let clock = FakeClock::new();
    let mut log = Vec::new();
    let lookup = |k: &str| env.get(k).cloned();
    let code = run(&command, &lookup, &clock, &mut log);
    let log = String::from_utf8(log).unwrap();
    assert_no_secrets(&log, &out);
    Outcome {
        code,
        log,
        clock,
        _dir: dir,
        out,
    }
}

fn fuelcheck(with_reference: bool) -> impl FnOnce(PathBuf) -> Command {
    move |out| Command::Fuelcheck {
        out,
        with_reference,
    }
}

fn servosaver(prices: bool, reference: bool) -> impl FnOnce(PathBuf) -> Command {
    move |out| Command::Servosaver {
        out,
        prices,
        reference,
    }
}

fn assert_uuid_v4(value: Option<&str>) {
    let id = uuid::Uuid::parse_str(value.expect("transaction id header")).expect("valid uuid");
    assert_eq!(id.get_version_num(), 4);
}

fn file(out: &Path, name: &str) -> Vec<u8> {
    std::fs::read(out.join(name)).unwrap_or_else(|_| panic!("{name} written"))
}

#[test]
fn fuelcheck_sends_contract_headers_and_saves_bodies_byte_for_byte() {
    let prices = fixture("nsw-prices-2026-12-06T1854Z.json");
    let lovs = fixture("nsw-lovs-2026-12-06T1854Z.json");
    let server = MockServer::start(vec![
        (TOKEN_PATH, vec![token_ok()]),
        (NSW_PRICES, vec![ok(&prices)]),
        (NSW_LOVS, vec![ok(&lovs)]),
    ]);
    let r = run_with(env_for(&server, None), fuelcheck(true));
    assert_eq!(r.code, EXIT_OK, "{}", r.log);

    let token = &server.requests_to(TOKEN_PATH)[0];
    assert_eq!(
        token.query.as_deref(),
        Some("grant_type=client_credentials")
    );
    assert_eq!(token.header("Authorization"), Some(NSW_BASIC));

    let expected_ts = nsw_request_timestamp(r.clock.now_for_test());
    for path in [NSW_PRICES, NSW_LOVS] {
        let reqs = server.requests_to(path);
        assert_eq!(reqs.len(), 1);
        let req = &reqs[0];
        assert_eq!(
            req.header("Authorization"),
            Some(format!("Bearer {TOKEN}").as_str())
        );
        assert_eq!(req.header("apikey"), Some(NSW_KEY));
        assert_uuid_v4(req.header("transactionid"));
        assert_eq!(req.header("requesttimestamp"), Some(expected_ts.as_str()));
        assert_eq!(
            req.header("Content-Type"),
            Some("application/json; charset=utf-8")
        );
    }
    assert_ne!(
        server.requests_to(NSW_PRICES)[0].header("transactionid"),
        server.requests_to(NSW_LOVS)[0].header("transactionid")
    );

    assert_eq!(file(&r.out, "prices.json"), prices);
    assert_eq!(file(&r.out, "lovs.json"), lovs);
    assert!(r.clock.sleeps().is_empty());
}

#[test]
fn nsw_request_timestamp_is_12_hour_utc() {
    use chrono::TimeZone;
    let t = chrono::Utc
        .with_ymd_and_hms(2026, 12, 6, 18, 54, 3)
        .unwrap();
    assert_eq!(nsw_request_timestamp(t), "06/12/2026 06:54:03 PM");
    let t = chrono::Utc.with_ymd_and_hms(2026, 1, 2, 0, 5, 9).unwrap();
    assert_eq!(nsw_request_timestamp(t), "02/01/2026 12:05:09 AM");
}

#[test]
fn fetch_json_matches_contract_shape_and_counts_token_call() {
    let prices = fixture("nsw-prices-2026-12-06T1854Z.json");
    let lovs = fixture("nsw-lovs-2026-12-06T1854Z.json");
    let server = MockServer::start(vec![
        (TOKEN_PATH, vec![token_ok()]),
        (NSW_PRICES, vec![ok(&prices)]),
        (NSW_LOVS, vec![ok(&lovs)]),
    ]);
    let r = run_with(env_for(&server, None), fuelcheck(true));
    assert_eq!(r.code, EXIT_OK, "{}", r.log);

    let manifest = r.manifest();
    let mut keys: Vec<_> = manifest.as_object().unwrap().keys().cloned().collect();
    keys.sort();
    assert_eq!(keys, ["calls", "endpoints", "fetched_at", "source"]);
    assert_eq!(manifest["source"], "fuelcheck");
    assert_eq!(manifest["fetched_at"], "2026-12-06T18:54:00Z");
    assert_eq!(manifest["calls"], 3);

    let endpoints = manifest["endpoints"].as_array().unwrap();
    assert_eq!(endpoints.len(), 2);
    let prices_entry = &endpoints[0];
    let mut keys: Vec<_> = prices_entry.as_object().unwrap().keys().cloned().collect();
    keys.sort();
    assert_eq!(
        keys,
        ["attempts", "bytes", "fetched_at", "file", "name", "status"]
    );
    assert_eq!(prices_entry["name"], "prices");
    assert_eq!(prices_entry["file"], "prices.json");
    assert_eq!(prices_entry["status"], 200);
    assert_eq!(prices_entry["bytes"], prices.len());
    assert_eq!(prices_entry["attempts"], 1);
    assert_eq!(prices_entry["fetched_at"], "2026-12-06T18:54:00Z");
    assert_eq!(endpoints[1]["name"], "lovs");
    assert_eq!(endpoints[1]["file"], "lovs.json");
    assert_eq!(endpoints[1]["bytes"], lovs.len());
}

#[test]
fn fuelcheck_without_reference_skips_lovs() {
    let server = MockServer::start(vec![
        (TOKEN_PATH, vec![token_ok()]),
        (NSW_PRICES, vec![ok(b"{\"stations\":[],\"prices\":[]}")]),
    ]);
    let r = run_with(env_for(&server, None), fuelcheck(false));
    assert_eq!(r.code, EXIT_OK, "{}", r.log);
    assert!(server.requests_to(NSW_LOVS).is_empty());
    assert!(!r.out.join("lovs.json").exists());
    assert_eq!(r.manifest()["calls"], 2);
    assert_eq!(r.manifest()["endpoints"].as_array().unwrap().len(), 1);
}

#[test]
fn servosaver_sends_contract_headers_and_saves_all_endpoints() {
    let bodies = [
        (
            VIC_PRICES,
            "prices.json",
            fixture("vic-prices-2026-12-06T1854Z.json"),
        ),
        (
            VIC_STATIONS,
            "reference-stations.json",
            fixture("vic-reference-data-stations-2026-12-06T1854Z.json"),
        ),
        (
            VIC_TYPES,
            "reference-types.json",
            fixture("vic-reference-data-types-2026-12-06T1854Z.json"),
        ),
        (
            VIC_BRANDS,
            "reference-brands.json",
            fixture("vic-reference-data-brands-2026-12-06T1854Z.json"),
        ),
    ];
    let server = MockServer::start(
        bodies
            .iter()
            .map(|(path, _, body)| (*path, vec![ok(body)]))
            .collect(),
    );
    let r = run_with(env_for(&server, None), servosaver(true, true));
    assert_eq!(r.code, EXIT_OK, "{}", r.log);

    let reqs = server.requests();
    assert_eq!(reqs.len(), 4);
    for req in &reqs {
        assert_eq!(req.header("x-consumer-id"), Some(VIC_ID));
        assert_uuid_v4(req.header("x-transactionid"));
        assert_eq!(req.header("User-Agent"), Some("servosaurus/0.1"));
    }
    for (_, name, body) in &bodies {
        assert_eq!(&file(&r.out, name), body);
    }
    let manifest = r.manifest();
    assert_eq!(manifest["source"], "servosaver");
    assert_eq!(manifest["calls"], 4);
    let names: Vec<_> = manifest["endpoints"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["name"].as_str().unwrap().to_string())
        .collect();
    assert_eq!(
        names,
        [
            "prices",
            "reference-stations",
            "reference-types",
            "reference-brands"
        ]
    );
}

#[test]
fn servosaver_reference_only_skips_prices() {
    let server = MockServer::start(vec![
        (VIC_STATIONS, vec![ok(b"{}")]),
        (VIC_TYPES, vec![ok(b"{}")]),
        (VIC_BRANDS, vec![ok(b"{}")]),
    ]);
    let r = run_with(env_for(&server, None), servosaver(false, true));
    assert_eq!(r.code, EXIT_OK, "{}", r.log);
    assert!(server.requests_to(VIC_PRICES).is_empty());
    assert!(!r.out.join("prices.json").exists());
    assert_eq!(r.manifest()["calls"], 3);
}

#[test]
fn servosaver_429_waits_a_full_minute_then_retries() {
    let server = MockServer::start(vec![(
        VIC_PRICES,
        vec![status(429), ok(b"{\"fuelPriceDetails\":[]}")],
    )]);
    let r = run_with(env_for(&server, None), servosaver(true, false));
    assert_eq!(r.code, EXIT_OK, "{}", r.log);
    assert_eq!(r.clock.sleeps(), [Duration::from_secs(60)]);
    assert_eq!(server.requests_to(VIC_PRICES).len(), 2);
    assert_eq!(r.manifest()["calls"], 2);
    let entry = r.endpoint("prices");
    assert_eq!(entry["attempts"], 2);
    assert_eq!(entry["status"], 200);
    assert_eq!(entry["fetched_at"], "2026-12-06T18:55:00Z");
}

#[test]
fn servosaver_repeated_429_gives_up_after_max_attempts() {
    let server = MockServer::start(vec![(
        VIC_PRICES,
        vec![status(429), status(429), status(429)],
    )]);
    let r = run_with(env_for(&server, None), servosaver(true, false));
    assert_eq!(r.code, EXIT_FAILED);
    assert_eq!(
        r.clock.sleeps(),
        [Duration::from_secs(60), Duration::from_secs(60)]
    );
    assert_eq!(server.requests_to(VIC_PRICES).len(), 3);
    assert_eq!(r.manifest()["calls"], 3);
}

#[test]
fn servosaver_403_is_never_retried() {
    let server = MockServer::start(vec![(VIC_PRICES, vec![status(403), ok(b"{}")])]);
    let r = run_with(env_for(&server, None), servosaver(true, true));
    assert_eq!(r.code, EXIT_FAILED);
    assert_eq!(
        server.requests().len(),
        1,
        "no retry and no later endpoints"
    );
    assert!(r.clock.sleeps().is_empty());
    assert!(!r.out.join("prices.json").exists());
    assert_eq!(r.manifest()["calls"], 1);
    assert!(r.log.contains("HTTP 403"), "{}", r.log);
}

#[test]
fn fuelcheck_403_is_never_retried() {
    let server = MockServer::start(vec![
        (TOKEN_PATH, vec![token_ok()]),
        (NSW_PRICES, vec![status(403), ok(b"{}")]),
    ]);
    let r = run_with(env_for(&server, None), fuelcheck(true));
    assert_eq!(r.code, EXIT_FAILED);
    assert_eq!(server.requests_to(NSW_PRICES).len(), 1);
    assert!(server.requests_to(NSW_LOVS).is_empty());
    assert!(r.clock.sleeps().is_empty());
    assert_eq!(r.manifest()["calls"], 2);
}

#[test]
fn fuelcheck_429_is_not_retried() {
    let server = MockServer::start(vec![
        (TOKEN_PATH, vec![token_ok()]),
        (NSW_PRICES, vec![status(429), ok(b"{}")]),
    ]);
    let r = run_with(env_for(&server, None), fuelcheck(false));
    assert_eq!(r.code, EXIT_FAILED);
    assert_eq!(server.requests_to(NSW_PRICES).len(), 1);
    assert!(r.clock.sleeps().is_empty());
}

#[test]
fn server_errors_retry_with_backoff_up_to_three_attempts() {
    let server = MockServer::start(vec![(
        VIC_PRICES,
        vec![status(500), status(502), status(503), ok(b"{}")],
    )]);
    let r = run_with(env_for(&server, None), servosaver(true, false));
    assert_eq!(r.code, EXIT_FAILED);
    assert_eq!(server.requests_to(VIC_PRICES).len(), 3);
    assert_eq!(
        r.clock.sleeps(),
        [Duration::from_secs(1), Duration::from_secs(2)]
    );
    assert!(!r.out.join("prices.json").exists());
    assert_eq!(r.manifest()["calls"], 3);
    assert!(r.log.contains("HTTP 503 after 3 attempt"), "{}", r.log);
}

#[test]
fn calls_count_token_and_retries() {
    let server = MockServer::start(vec![
        (TOKEN_PATH, vec![status(500), token_ok()]),
        (NSW_PRICES, vec![status(503), status(502), ok(b"{}")]),
    ]);
    let r = run_with(env_for(&server, None), fuelcheck(false));
    assert_eq!(r.code, EXIT_OK, "{}", r.log);
    assert_eq!(r.manifest()["calls"], 5);
    assert_eq!(r.endpoint("prices")["attempts"], 3);
    assert_eq!(
        r.clock.sleeps(),
        [
            Duration::from_secs(1),
            Duration::from_secs(1),
            Duration::from_secs(2)
        ]
    );
}

#[test]
fn network_errors_retry_then_exit_1() {
    let closed = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", closed.local_addr().unwrap());
    drop(closed);
    let server = MockServer::start(vec![]);
    let mut env = env_for(&server, None);
    env.insert("VIC_BASE_URL".into(), url);
    let r = run_with(env, servosaver(true, false));
    assert_eq!(r.code, EXIT_FAILED);
    assert_eq!(r.manifest()["calls"], 3);
    assert_eq!(
        r.clock.sleeps(),
        [Duration::from_secs(1), Duration::from_secs(2)]
    );
}

#[test]
fn partial_failure_keeps_earlier_files_and_exits_1() {
    let server = MockServer::start(vec![
        (VIC_PRICES, vec![ok(b"{\"fuelPriceDetails\":[]}")]),
        (VIC_STATIONS, vec![status(403)]),
    ]);
    let r = run_with(env_for(&server, None), servosaver(true, true));
    assert_eq!(r.code, EXIT_FAILED);
    assert!(r.out.join("prices.json").exists());
    assert!(!r.out.join("reference-stations.json").exists());
    assert!(server.requests_to(VIC_TYPES).is_empty());
    assert_eq!(r.manifest()["calls"], 2);
    assert_eq!(r.manifest()["endpoints"].as_array().unwrap().len(), 1);
}

#[test]
fn bad_token_response_exits_1() {
    let server = MockServer::start(vec![(TOKEN_PATH, vec![ok(b"not json")])]);
    let r = run_with(env_for(&server, None), fuelcheck(false));
    assert_eq!(r.code, EXIT_FAILED);
    assert!(server.requests_to(NSW_PRICES).is_empty());
}

#[test]
fn token_rejected_exits_1_without_retry() {
    let server = MockServer::start(vec![(TOKEN_PATH, vec![status(401), token_ok()])]);
    let r = run_with(env_for(&server, None), fuelcheck(false));
    assert_eq!(r.code, EXIT_FAILED);
    assert_eq!(server.requests().len(), 1);
}

#[test]
fn missing_credentials_exit_2_before_any_request() {
    let server = MockServer::start(vec![]);
    for key in ["NSW_API_KEY", "NSW_BASIC_AUTH"] {
        let r = run_with(env_for(&server, Some(key)), fuelcheck(false));
        assert_eq!(r.code, EXIT_CONFIG, "{key}");
        assert!(r.log.contains(key), "{}", r.log);
    }
    let r = run_with(
        env_for(&server, Some("VIC_CONSUMER_ID")),
        servosaver(true, false),
    );
    assert_eq!(r.code, EXIT_CONFIG);

    let mut env = env_for(&server, None);
    env.insert("NSW_API_KEY".into(), "  ".into());
    let r = run_with(env, fuelcheck(false));
    assert_eq!(r.code, EXIT_CONFIG);

    assert!(server.requests().is_empty());
}

#[test]
fn servosaver_without_endpoint_flags_exits_2() {
    let server = MockServer::start(vec![]);
    let r = run_with(env_for(&server, None), servosaver(false, false));
    assert_eq!(r.code, EXIT_CONFIG);
    assert!(server.requests().is_empty());
}

#[test]
fn unwritable_output_directory_exits_2_before_any_request() {
    use std::os::unix::fs::PermissionsExt;
    let server = MockServer::start(vec![(VIC_PRICES, vec![ok(b"{}")])]);
    let dir = tempfile::tempdir().unwrap();
    let out = dir.path().join("raw");
    std::fs::create_dir(&out).unwrap();
    std::fs::set_permissions(&out, std::fs::Permissions::from_mode(0o555)).unwrap();
    if std::fs::write(out.join("probe"), b"").is_ok() {
        eprintln!("skipping: permissions not enforced for this user");
        return;
    }
    let env = env_for(&server, None);
    let lookup = |k: &str| env.get(k).cloned();
    let mut log = Vec::new();
    let command = Command::Servosaver {
        out: out.clone(),
        prices: true,
        reference: false,
    };
    let code = run(&command, &lookup, &FakeClock::new(), &mut log);
    std::fs::set_permissions(&out, std::fs::Permissions::from_mode(0o755)).unwrap();
    assert_eq!(code, EXIT_CONFIG);
    assert!(server.requests().is_empty());
}

#[test]
fn redirects_are_not_followed() {
    let server = MockServer::start(vec![
        (VIC_PRICES, vec![status(302)]),
        (REDIRECT_TARGET, vec![ok(b"{}")]),
    ]);
    let r = run_with(env_for(&server, None), servosaver(true, false));
    assert_eq!(r.code, EXIT_FAILED);
    assert!(server.requests_to(REDIRECT_TARGET).is_empty());
    assert!(!r.out.join("prices.json").exists());
    assert_eq!(r.manifest()["calls"], 1);
}

#[test]
fn malformed_base_url_exits_2_without_counting_calls() {
    let server = MockServer::start(vec![]);
    for bad in ["not a url", "ftp://example.invalid", "http://"] {
        let mut env = env_for(&server, None);
        env.insert("VIC_BASE_URL".into(), bad.into());
        let r = run_with(env, servosaver(true, false));
        assert_eq!(r.code, EXIT_CONFIG, "{bad}");
        assert!(r.log.contains("VIC_BASE_URL"), "{}", r.log);
        assert!(r.clock.sleeps().is_empty());

        let mut env = env_for(&server, None);
        env.insert("NSW_BASE_URL".into(), bad.into());
        let r = run_with(env, fuelcheck(false));
        assert_eq!(r.code, EXIT_CONFIG, "{bad}");
    }
}
