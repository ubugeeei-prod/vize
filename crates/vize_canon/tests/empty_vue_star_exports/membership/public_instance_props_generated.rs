//! Two finite readonly public-prop edits; all original membership rows stay owned.
use super::support;
use serde_json::{Value, json};
use std::fs;

fn record() -> Value {
    let bytes = fs::read(
        support::corpus().join("malformed-membership/public-instance-props-generated-14332.json"),
    )
    .unwrap();
    assert_eq!(
        support::hash(&bytes),
        "76813ac3d7a939c4358015566815669de48810f41c71d0cb2171e99ed8c478c7"
    );
    let record: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(record["version"], 1);
    assert_eq!(
        record["kind"],
        "exact-readonly-public-props-generated-successor"
    );
    assert_eq!(record["pullRequest"], 14332);
    assert_eq!(record["nativeAcceptanceCredit"], false);
    record
}

fn successor(before: &str, record: &Value, entry: &Value) -> String {
    assert_eq!(before, entry["beforeWholeUtf8"].as_str().unwrap());
    assert_eq!(json!(before.len()), entry["before"][1]);
    assert_eq!(support::hash(before.as_bytes()), entry["before"][2]);
    let mut current = before.to_owned();
    for edit in record["edits"].as_array().unwrap() {
        let old = edit["before"].as_str().unwrap();
        let new = edit["after"].as_str().unwrap();
        assert_eq!(current.matches(old).count(), 1);
        assert_eq!(current.matches(new).count(), 0);
        current = current.replacen(old, new, 1);
    }
    assert_eq!(current, entry["afterWholeUtf8"].as_str().unwrap());
    assert_eq!(json!(current.len()), entry["after"][1]);
    assert_eq!(support::hash(current.as_bytes()), entry["after"][2]);
    assert_eq!(current.len() - before.len(), 36);
    current
}

pub(super) fn apply(manifest: &mut Value, members: &mut [Value]) {
    let record = record();
    let entries = record["entries"].as_array().unwrap();
    assert_eq!(entries.len(), 2);
    for (offset, entry) in entries.iter().enumerate() {
        let index = 74 + offset;
        assert_eq!(entry["entry"], index);
        assert_eq!(entry["before"][0], entry["after"][0]);
        let member = members.get_mut(index).unwrap();
        assert_eq!(*member, entry["before"]);
        successor(entry["beforeWholeUtf8"].as_str().unwrap(), &record, entry);
        *member = entry["after"].clone();
    }
    manifest["provenance"]["readonlyPublicProps14332"] = record;
}

pub(super) fn current_bodies() -> Vec<String> {
    let record = record();
    super::jsx_union_spread_generated::current_bodies()
        .iter()
        .zip(record["entries"].as_array().unwrap())
        .map(|(before, entry)| successor(before, &record, entry))
        .collect()
}

#[test]
fn exact_readonly_successors_preserve_the_complete_predecessors() {
    let record = record();
    let bodies = super::jsx_union_spread_generated::current_bodies();
    for (before, entry) in bodies.iter().zip(record["entries"].as_array().unwrap()) {
        successor(before, &record, entry);
        for changed in [
            vize_carton::cstr!("{before}\n"),
            vize_carton::cstr!("{before}{before}"),
        ] {
            assert!(std::panic::catch_unwind(|| successor(&changed, &record, entry)).is_err());
        }
    }
}
