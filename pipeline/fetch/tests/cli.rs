//! Runs the real binary: process exit codes and a credential scan of stdout, stderr and
//! every written file.

mod common;

use std::process::Command;

use common::*;

struct Run {
    code: i32,
    _dir: tempfile::TempDir,
}

fn servo_fetch(server: &MockServer, drop: Option<&str>, args: &[&str]) -> Run {
    let dir = tempfile::tempdir().unwrap();
    let out = dir.path().join("raw");
    let output = Command::new(env!("CARGO_BIN_EXE_servo-fetch"))
        .env_clear()
        .envs(env_for(server, drop))
        .args(args)
        .arg("--out")
        .arg(&out)
        .output()
        .expect("run servo-fetch");
    let text = format!(
        "{}{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    assert_no_secrets(&text, &out);
    Run {
        code: output.status.code().expect("exit code"),
        _dir: dir,
    }
}

#[test]
fn exit_0_when_all_endpoints_saved() {
    let server = MockServer::start(vec![
        (TOKEN_PATH, vec![token_ok()]),
        (NSW_PRICES, vec![ok(b"{\"stations\":[],\"prices\":[]}")]),
        (NSW_LOVS, vec![ok(b"{}")]),
    ]);
    assert_eq!(
        servo_fetch(&server, None, &["fuelcheck", "--with-reference"]).code,
        0
    );
}

#[test]
fn exit_1_when_an_endpoint_fails() {
    let server = MockServer::start(vec![(VIC_PRICES, vec![status(403)])]);
    assert_eq!(
        servo_fetch(&server, None, &["servosaver", "--prices"]).code,
        1
    );

    let server = MockServer::start(vec![(TOKEN_PATH, vec![status(401)])]);
    assert_eq!(servo_fetch(&server, None, &["fuelcheck"]).code, 1);

    let server = MockServer::start(vec![
        (TOKEN_PATH, vec![token_ok()]),
        (NSW_PRICES, vec![status(403)]),
    ]);
    assert_eq!(servo_fetch(&server, None, &["fuelcheck"]).code, 1);
}

#[test]
fn exit_2_on_configuration_errors() {
    let server = MockServer::start(vec![]);
    assert_eq!(
        servo_fetch(&server, Some("NSW_API_KEY"), &["fuelcheck"]).code,
        2
    );
    assert_eq!(
        servo_fetch(&server, Some("NSW_BASIC_AUTH"), &["fuelcheck"]).code,
        2
    );
    assert_eq!(
        servo_fetch(
            &server,
            Some("VIC_CONSUMER_ID"),
            &["servosaver", "--prices"]
        )
        .code,
        2
    );
    assert_eq!(servo_fetch(&server, None, &["servosaver"]).code, 2);
    assert_eq!(servo_fetch(&server, None, &["bogus"]).code, 2);
    assert_eq!(servo_fetch(&server, None, &["fuelcheck", "--nope"]).code, 2);
    assert!(server.requests().is_empty());

    let missing_out = Command::new(env!("CARGO_BIN_EXE_servo-fetch"))
        .env_clear()
        .args(["fuelcheck"])
        .output()
        .unwrap();
    assert_eq!(missing_out.status.code(), Some(2));
}
