//! Dedicated Transition runner keeps retained walk probes in their own binary.

use serde_json::Value;
use std::{
    io::Write,
    path::Path,
    process::{Command, Stdio},
};

pub(super) fn trace(input: Value) -> Vec<Value> {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../tests/tooling/support/davinci-transition-trace.mjs");
    let mut child = Command::new("node")
        .arg(path)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("start mounted controlled Transition runner");
    child
        .stdin
        .take()
        .unwrap()
        .write_all(input.to_string().as_bytes())
        .unwrap();
    let output = child.wait_with_output().unwrap();
    assert!(
        output.status.success(),
        "Transition runner failed for {} ({}):\ninput:\n{}\nstdout:\n{}\nstdout bytes:\n{:?}\nstderr:\n{}\nstderr bytes:\n{:?}",
        input
            .get("scenario")
            .and_then(Value::as_str)
            .unwrap_or("<missing>"),
        output.status,
        input,
        String::from_utf8_lossy(&output.stdout),
        output.stdout,
        String::from_utf8_lossy(&output.stderr),
        output.stderr
    );
    serde_json::from_slice(&output.stdout)
        .unwrap_or_else(|error| panic!("{error}: {}", String::from_utf8_lossy(&output.stdout)))
}
