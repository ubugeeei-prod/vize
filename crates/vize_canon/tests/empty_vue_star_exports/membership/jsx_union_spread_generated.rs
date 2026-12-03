//! Exact generated successors for the TSX union-spread source: every component
//! constructor gains the `$JsxSource` type parameter and passes it on.
use super::support;
use serde_json::{Value, json};
use std::fs;

const RECORD: &str = "malformed-membership/jsx-union-spread-generated.json";
const RECORD_SHA: &str = "452ac16597d15901203040218c7205e03bc53e113605954e99fb6cabaffa26a1";

fn record() -> Value {
    let bytes = fs::read(support::corpus().join(RECORD)).unwrap();
    assert_eq!(support::hash(&bytes), RECORD_SHA);
    let record: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(record["version"], 1);
    assert_eq!(record["kind"], "exact-jsx-union-spread-generated-successor");
    assert_eq!(record["nativeAcceptanceCredit"], false);
    record
}

/// Both constructor edits, once each, on the authenticated predecessor bytes.
fn successor_body(current: &str, record: &Value, entry: &Value) -> String {
    assert_eq!(json!(current.len()), entry["before"][1]);
    assert_eq!(support::hash(current.as_bytes()), entry["before"][2]);
    let mut successor = current.to_owned();
    for edit in record["edits"].as_array().unwrap() {
        let before = edit["before"].as_str().unwrap();
        let after = edit["after"].as_str().unwrap();
        assert_eq!(successor.matches(before).count(), 1);
        assert_eq!(successor.matches(after).count(), 0);
        successor = successor.replacen(before, after, 1);
    }
    assert_eq!(
        (
            json!(successor.len()),
            json!(support::hash(successor.as_bytes()))
        ),
        (entry["after"][1].clone(), entry["after"][2].clone()),
        "{}",
        entry["after"][0]
    );
    assert_eq!(json!(successor.len() - current.len()), entry["deltaBytes"]);
    successor
}

pub(super) fn apply(manifest: &mut Value, members: &mut [Value]) {
    let record = record();
    let entries = record["entries"].as_array().unwrap();
    assert_eq!(entries.len(), 2);
    for (index, entry) in entries.iter().enumerate() {
        let member_index = index + 74;
        assert_eq!(entry["entry"], member_index);
        assert_eq!(entry["after"][0], entry["before"][0]);
        let member = members.get_mut(member_index).unwrap();
        assert_eq!(*member, entry["before"]);
        *member = entry["after"].clone();
    }
    manifest["provenance"]["currentJsxUnionSpreadGenerated"] = record;
}

pub(super) fn current_bodies() -> Vec<String> {
    let record = record();
    super::fallthrough_source_generated::current_bodies()
        .iter()
        .zip(record["entries"].as_array().unwrap())
        .map(|(body, entry)| successor_body(body, &record, entry))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_generated_successors_reconstruct_from_the_authenticated_predecessors() {
        let record = record();
        for (index, body) in current_bodies().iter().enumerate() {
            davinci_test_support::golden_capture::capture_golden(
                &format!("malformed-public-props-prior-{index}.ts"),
                body,
            );
        }
        let bodies = super::super::fallthrough_source_generated::current_bodies();
        let entries = record["entries"].as_array().unwrap();
        assert_eq!(bodies.len(), entries.len());
        for (body, entry) in bodies.iter().zip(entries) {
            successor_body(body, &record, entry);
            for changed in [
                format!("{body}\n"),
                body.replacen("$JsxProps>>", "$JsxProps>> ", 1),
            ] {
                assert!(
                    std::panic::catch_unwind(|| successor_body(&changed, &record, entry)).is_err()
                );
            }
        }
    }
}
