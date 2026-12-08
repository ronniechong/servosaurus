#![allow(dead_code)]

use std::cell::RefCell;
use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::Duration;

use chrono::{DateTime, TimeZone, Utc};
use servo_fetch::Clock;

pub const NSW_KEY: &str = "SENTINEL-nsw-api-key-7f3a";
pub const NSW_BASIC: &str = "Basic U0VOVElORUwtYmFzaWMtYXV0aC05YzFk";
pub const VIC_ID: &str = "SENTINEL-vic-consumer-id-4e2b";
pub const TOKEN: &str = "SENTINEL-access-token-b81c";
pub const SECRETS: [&str; 4] = [NSW_KEY, NSW_BASIC, VIC_ID, TOKEN];

pub const TOKEN_PATH: &str = "/oauth/client_credential/accesstoken";
pub const NSW_PRICES: &str = "/FuelPriceCheck/v2/fuel/prices";
pub const NSW_LOVS: &str = "/FuelCheckRefData/v2/fuel/lovs";
pub const VIC_PRICES: &str = "/fuel/prices";
pub const VIC_STATIONS: &str = "/fuel/reference-data/stations";
pub const VIC_TYPES: &str = "/fuel/reference-data/fuel-types";
pub const VIC_BRANDS: &str = "/fuel/reference-data/brands";
pub const REDIRECT_TARGET: &str = "/redirected";

#[derive(Debug, Clone)]
pub struct Recorded {
    pub path: String,
    pub query: Option<String>,
    pub headers: Vec<(String, String)>,
}

impl Recorded {
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
    }
}

/// Local scripted HTTP server: each path replies with its queued responses in order,
/// and 404s once the queue is exhausted. Every request is recorded.
pub struct MockServer {
    pub url: String,
    server: Arc<tiny_http::Server>,
    requests: Arc<Mutex<Vec<Recorded>>>,
    handle: Option<JoinHandle<()>>,
}

pub type Script = Vec<(&'static str, Vec<(u16, Vec<u8>)>)>;

impl MockServer {
    pub fn start(script: Script) -> MockServer {
        let server = Arc::new(tiny_http::Server::http("127.0.0.1:0").expect("bind mock server"));
        let url = format!("http://{}", server.server_addr().to_ip().unwrap());
        let requests = Arc::new(Mutex::new(Vec::new()));
        let mut queues: HashMap<String, VecDeque<(u16, Vec<u8>)>> = script
            .into_iter()
            .map(|(path, responses)| (path.to_string(), responses.into()))
            .collect();
        let (srv, reqs) = (server.clone(), requests.clone());
        let handle = std::thread::spawn(move || {
            for request in srv.incoming_requests() {
                let (path, query) = match request.url().split_once('?') {
                    Some((p, q)) => (p.to_string(), Some(q.to_string())),
                    None => (request.url().to_string(), None),
                };
                let headers = request
                    .headers()
                    .iter()
                    .map(|h| (h.field.to_string(), h.value.to_string()))
                    .collect();
                reqs.lock().unwrap().push(Recorded {
                    path: path.clone(),
                    query,
                    headers,
                });
                let (status, body) = queues
                    .get_mut(&path)
                    .and_then(|q| q.pop_front())
                    .unwrap_or((404, b"{\"error\":\"unscripted\"}".to_vec()));
                let _ =
                    request.respond(tiny_http::Response::from_data(body).with_status_code(status));
            }
        });
        MockServer {
            url,
            server,
            requests,
            handle: Some(handle),
        }
    }

    pub fn requests(&self) -> Vec<Recorded> {
        self.requests.lock().unwrap().clone()
    }

    pub fn requests_to(&self, path: &str) -> Vec<Recorded> {
        self.requests()
            .into_iter()
            .filter(|r| r.path == path)
            .collect()
    }
}

impl Drop for MockServer {
    fn drop(&mut self) {
        self.server.unblock();
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
        }
    }
}

/// Clock that records sleeps instead of performing them and advances its own time.
pub struct FakeClock {
    now: RefCell<DateTime<Utc>>,
    pub sleeps: RefCell<Vec<Duration>>,
}

impl FakeClock {
    pub fn new() -> FakeClock {
        FakeClock {
            now: RefCell::new(Utc.with_ymd_and_hms(2026, 12, 6, 18, 54, 0).unwrap()),
            sleeps: RefCell::new(Vec::new()),
        }
    }

    /// Start time; every test request in a run without sleeps carries it.
    pub fn now_for_test(&self) -> DateTime<Utc> {
        *self.now.borrow()
    }

    pub fn sleeps(&self) -> Vec<Duration> {
        self.sleeps.borrow().clone()
    }
}

impl Clock for FakeClock {
    fn now(&self) -> DateTime<Utc> {
        *self.now.borrow()
    }
    fn sleep(&self, duration: Duration) {
        self.sleeps.borrow_mut().push(duration);
        let next = *self.now.borrow() + chrono::Duration::from_std(duration).unwrap();
        *self.now.borrow_mut() = next;
    }
}

pub fn ok(body: &[u8]) -> (u16, Vec<u8>) {
    (200, body.to_vec())
}

pub fn status(code: u16) -> (u16, Vec<u8>) {
    (code, format!("{{\"status\":{code}}}").into_bytes())
}

pub fn token_ok() -> (u16, Vec<u8>) {
    ok(format!("{{\"access_token\":\"{TOKEN}\",\"expires_in\":\"43199\"}}").as_bytes())
}

pub fn fixture(name: &str) -> Vec<u8> {
    let path = format!("{}/../../fixtures/{name}", env!("CARGO_MANIFEST_DIR"));
    std::fs::read(&path).unwrap_or_else(|e| panic!("reading {path}: {e}"))
}

/// Environment for a run against `server`; `drop` removes one variable.
pub fn env_for(server: &MockServer, drop: Option<&str>) -> HashMap<String, String> {
    let mut env: HashMap<String, String> = [
        ("NSW_API_KEY", NSW_KEY),
        ("NSW_BASIC_AUTH", NSW_BASIC),
        ("VIC_CONSUMER_ID", VIC_ID),
    ]
    .into_iter()
    .map(|(k, v)| (k.to_string(), v.to_string()))
    .collect();
    env.insert("NSW_BASE_URL".into(), server.url.clone());
    env.insert("VIC_BASE_URL".into(), server.url.clone());
    if let Some(key) = drop {
        env.remove(key);
    }
    env
}

/// Asserts no credential value appears in `text` or in any file under `dir`.
pub fn assert_no_secrets(text: &str, dir: &std::path::Path) {
    for secret in SECRETS {
        assert!(!text.contains(secret), "secret leaked to output: {text}");
    }
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries {
            let path = entry.unwrap().path();
            let bytes = std::fs::read(&path).unwrap();
            let content = String::from_utf8_lossy(&bytes);
            for secret in SECRETS {
                assert!(
                    !content.contains(secret),
                    "secret leaked to {}",
                    path.display()
                );
            }
        }
    }
}
