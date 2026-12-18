//! Authenticate the exact keyed-slot export edit, without native admission.
#![expect(clippy::disallowed_types, reason = "JSON fixtures use std strings")]

use sha2::{Digest, Sha256};
use std::path::Path;

fn hash(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn before_generic_forwarding(root: &Path, path: &str, current: String) -> String {
    let bytes = std::fs::read(
        root.join("tests/_fixtures/tooling/generic-forwarded-default-source-14943.json"),
    )
    .unwrap();
    assert_eq!(
        hash(&bytes),
        "82e8d5b8f3798a4c3e86575ba6a8a5ebceaab7acca3992eb7097e396aa9df836"
    );
    let record: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(record["schema"], "vize.genericForwardedDefaultSource.v1");
    if record["path"] != path || record["after"]["sha256"] != hash(current.as_bytes()) {
        return current;
    }
    assert_eq!(record["after"]["bytes"], serde_json::json!(current.len()));
    let mut previous = current;
    for hunk in record["hunks"].as_array().unwrap() {
        let after = hunk["after"].as_str().unwrap();
        assert!(!after.is_empty());
        assert_eq!(previous.matches(after).count(), 1);
        previous = previous.replacen(after, hunk["before"].as_str().unwrap(), 1);
    }
    assert_eq!(record["before"]["bytes"], serde_json::json!(previous.len()));
    assert_eq!(record["before"]["sha256"], hash(previous.as_bytes()));
    previous
}

pub(crate) fn before(root: &Path, path: &str, current: String) -> String {
    let current = before_generic_forwarding(root, path, current);
    let bytes =
        std::fs::read(root.join("tests/_fixtures/tooling/keyed-slot-resolver-source-14770.json"))
            .unwrap();
    assert_eq!(
        hash(&bytes),
        "ccf50cf8eca392921e3781d86f89cab16bdca0bd47210e86437fac8041102e2b"
    );
    let record: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(record["schema"], "vize.keyedSlotResolverSource.v1");
    assert_eq!(
        record["credit"],
        serde_json::json!({"compiled": false, "native": false, "performance": false})
    );
    if record["path"] != path || record["after"]["sha256"] != hash(current.as_bytes()) {
        return current;
    }
    assert_eq!(record["after"]["bytes"], serde_json::json!(current.len()));
    let mut previous = current;
    for hunk in record["hunks"].as_array().unwrap() {
        let after = hunk["after"].as_str().unwrap();
        assert!(!after.is_empty());
        assert_eq!(previous.matches(after).count(), 1);
        previous = previous.replacen(after, hunk["before"].as_str().unwrap(), 1);
    }
    assert_eq!(record["before"]["bytes"], serde_json::json!(previous.len()));
    assert_eq!(record["before"]["sha256"], hash(previous.as_bytes()));
    previous
}
