//! Authenticate the exact public-instance edits, without native admission.
#![expect(clippy::disallowed_types, reason = "JSON fixtures use std strings")]

use sha2::{Digest, Sha256};
use std::path::Path;

/// Record, its SHA-256 and its schema. Newest first: each record's predecessor
/// is the next record's successor.
const RECORDS: [(&str, &str, &str); 2] = [
    (
        "tests/_fixtures/tooling/union-props-instance-source.json",
        "a7014ebe115992fbd4741d5d6d5a5fcb9e48b986f40e90ef7eccb5e324c8843f",
        "vize.unionPropsInstanceSource.v1",
    ),
    (
        "tests/_fixtures/tooling/public-slot-instance-source-14922.json",
        "1cc86cc904421518ed14499656d6d7805cf03dcc1d4afcd00aa5c3f08e40358a",
        "vize.publicSlotInstanceSource.v1",
    ),
];

fn hash(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

pub(crate) fn before(root: &Path, path: &str, mut current: String) -> String {
    for record in RECORDS {
        current = before_record(root, path, current, record);
    }
    current
}

fn before_record(
    root: &Path,
    path: &str,
    current: String,
    (file, digest, schema): (&str, &str, &str),
) -> String {
    let bytes = std::fs::read(root.join(file)).unwrap();
    assert_eq!(hash(&bytes), digest);
    let record: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(record["schema"], schema);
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
