//! Peel the component display-name edit off a producer's current bytes.
//!
//! The generator names a component's instance and checked component type
//! after its file. Older custody records pinned the producers before that
//! edit; they authenticate the exact predecessor this returns.
#![expect(clippy::disallowed_types, reason = "JSON fixtures use std strings")]

use sha2::{Digest, Sha256};
use std::path::Path;

mod keyed_slot_resolver_source;
mod public_slot_instance_source;

const RECORD: &str = "tests/_fixtures/tooling/component-display-names-source.json";
const RECORD_SHA256: &str = "bd2571e4ddbc724a6cefed803281eec9a5967d10ee4fa5ca95454abb228d9229";

fn hash(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// The predecessor of a recorded producer's current bytes; any other text is
/// returned unchanged.
pub(crate) fn before(root: &Path, path: &str, current: String) -> String {
    let current = public_slot_instance_source::before(root, path, current);
    let current = keyed_slot_resolver_source::before(root, path, current);
    let bytes = std::fs::read(root.join(RECORD)).unwrap();
    assert_eq!(hash(&bytes), RECORD_SHA256);
    let record: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(record["schema"], "vize.componentDisplayNamesSource.v1");
    assert_eq!(
        record["credit"],
        serde_json::json!({"compiled": false, "native": false, "performance": false})
    );
    let Some(file) = record["files"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["path"] == path)
    else {
        return current;
    };
    if hash(current.as_bytes()) != file["after"]["sha256"] {
        return current;
    }
    assert_eq!(serde_json::json!(current.len()), file["after"]["bytes"]);
    let mut previous = current;
    for hunk in file["hunks"].as_array().unwrap() {
        let after = hunk["after"].as_str().unwrap();
        assert!(!after.is_empty());
        assert_eq!(previous.matches(after).count(), 1);
        previous = previous.replacen(after, hunk["before"].as_str().unwrap(), 1);
    }
    assert_eq!(serde_json::json!(previous.len()), file["before"]["bytes"]);
    assert_eq!(hash(previous.as_bytes()), file["before"]["sha256"]);
    previous
}

/// Read `path` under `root`, or its frozen copy, as the records before this
/// edit pinned it.
pub(crate) fn read_before(root: &Path, path: &str) -> String {
    let frozen = root.join(format!("tests/_fixtures/byte-custody-history/{path}.txt"));
    let source = if frozen.is_file() {
        frozen
    } else {
        root.join(path)
    };
    before(root, path, std::fs::read_to_string(source).unwrap())
}
