//! Authenticate named-component source and restore its complete predecessor.

use super::support;
use serde_json::{Value, json};
use std::fs;

const SOURCE: &str = "crates/vize_canon/src/virtual_ts/generator/component_export.rs";
const RECORD: &str = "tests/_fixtures/tooling/named-component-source.json";
const RECORD_SHA: &str = "f631af1631b9fa17c8e55332f73c63dd39dc6e5d3af0fdbdd0b1092a5ad64048";

pub(super) fn source_before(path: &str, current: String) -> String {
    if path != SOURCE {
        return current;
    }
    let current = super::wrapper_props::source_before(path, current);
    let raw = fs::read(support::repository().join(RECORD)).unwrap();
    assert_eq!(support::hash(&raw), RECORD_SHA);
    let record: Value = serde_json::from_slice(&raw).unwrap();
    assert_eq!(record["schema"], "vize.namedComponentSource.v1");
    assert_eq!(
        record["credit"],
        json!({ "compiled": false, "native": false, "performance": false })
    );
    assert_eq!(record["source"], SOURCE);
    if support::hash(current.as_bytes()) != record["after"]["sha256"] {
        return current;
    }
    assert_eq!(json!(current.len()), record["after"]["bytes"]);
    let added = super::component_display_source::read_before(
        &support::repository(),
        record["added"]["path"].as_str().unwrap(),
    )
    .into_bytes();
    assert_eq!(json!(added.len()), record["added"]["bytes"]);
    assert_eq!(support::hash(&added), record["added"]["sha256"]);
    let mut previous = current;
    for hunk in record["hunks"].as_array().unwrap() {
        let after = hunk["after"].as_str().unwrap();
        assert_eq!(previous.matches(after).count(), 1);
        previous = previous.replacen(after, hunk["before"].as_str().unwrap(), 1);
    }
    let frozen = fs::read_to_string(
        support::repository().join(format!("tests/_fixtures/byte-custody/{SOURCE}")),
    )
    .unwrap();
    assert_eq!(previous, frozen);
    assert_eq!(json!(previous.len()), record["before"]["bytes"]);
    assert_eq!(
        support::hash(previous.as_bytes()),
        record["before"]["sha256"]
    );
    previous
}

#[test]
fn named_component_restores_every_predecessor_byte() {
    let current = fs::read_to_string(support::repository().join(SOURCE)).unwrap();
    let previous = source_before(SOURCE, current.clone());
    assert_ne!(current, previous);
    assert_eq!(source_before(SOURCE, previous.clone()), previous);
    let changed = format!("{current}\n");
    assert_eq!(source_before(SOURCE, changed.clone()), changed);
}
