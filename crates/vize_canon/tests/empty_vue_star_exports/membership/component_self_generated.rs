//! The separate component Self operand on the two complete malformed-case bodies.
//! Old references remain unchanged; the actual native full roster verifies these
//! authored postimages rather than granting semantic or release credit here.
use super::support;
use serde_json::{Value, json};
use std::fs;

const RECORD: &str = "malformed-membership/component-self-generated-13689.json";
const RECORD_SHA: &str = "2c3e86027ab2bd87357f70b7cd39429929fb439ac90ab29ab4754154cf6b62f4";
const BOUNDARY: &str = "} & $ComponentConstructor & $VueComponentOptions;";
const SELF: &str = " & { readonly __vizeComponentSelf?: (() => typeof __vize_component__) & { readonly raw: $ComponentInstance extends { readonly __vizeRawProps?: infer __P } ? __P : unknown; readonly props: Props }; }";

fn record() -> Value {
    let bytes = fs::read(support::corpus().join(RECORD)).unwrap();
    assert_eq!(support::hash(&bytes), RECORD_SHA);
    let record: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(record["version"], 1);
    assert_eq!(record["kind"], "exact-component-self-generated-successor");
    assert_eq!(record["issue"], 13689);
    assert_eq!(record["pullRequest"], 13912);
    assert_eq!(record["nativeAcceptanceCredit"], false);
    assert_eq!(
        record["observedProducer"],
        "70c3b5162ece76433f83320acd49af31f58ad162"
    );
    assert_eq!(record["observedRun"], 46174409002_i64);
    assert_eq!(record["observedJob"], 141070252123_i64);
    assert_eq!(record["observedMismatchEntry"], 74);
    assert_eq!(record["observedActual"], record["entries"][0]["after"]);
    record
}

/// Add exactly the owned operand to an authenticated complete predecessor.
/// Unrecognized source, placement and duplicate spellings produce no postimage.
fn successor_body(current: &str, entry: &Value) -> Option<String> {
    if current != entry["beforeWholeUtf8"].as_str()?
        || json!(current.len()) != entry["before"][1]
        || json!(support::hash(current.as_bytes())) != entry["before"][2]
        || current.matches(BOUNDARY).count() != 1
        || current.matches("__vizeComponentSelf").count() != 0
    {
        return None;
    }
    let boundary = format!("}}{SELF} & $ComponentConstructor & $VueComponentOptions;");
    let successor = current.replacen(BOUNDARY, &boundary, 1);
    if successor != entry["afterWholeUtf8"].as_str()?
        || json!(successor.len()) != entry["after"][1]
        || json!(support::hash(successor.as_bytes())) != entry["after"][2]
        || json!(successor.len() - current.len()) != entry["deltaBytes"]
    {
        return None;
    }
    Some(successor)
}

pub(super) fn apply(manifest: &mut Value, members: &mut [Value]) {
    let record = record();
    let entries = record["entries"].as_array().unwrap();
    assert_eq!(members.len(), 86);
    assert_eq!(entries.len(), 2);
    assert_eq!(SELF.len(), 198);
    for (entry, (index, path)) in entries.iter().zip([
        (74_usize, "project/A.vue.ts"),
        (75_usize, "project/B.vue.ts"),
    ]) {
        assert_eq!(entry["entry"], index);
        assert_eq!(entry["before"][0], path);
        assert_eq!(entry["after"][0], path);
        assert_eq!(entry["deltaBytes"], 198);
        let body = entry["beforeWholeUtf8"].as_str().unwrap();
        assert_eq!(
            successor_body(body, entry).as_deref(),
            entry["afterWholeUtf8"].as_str()
        );
        let member = members.get_mut(index).unwrap();
        assert_eq!(*member, entry["before"]);
        *member = entry["after"].clone();
    }
    manifest["provenance"]["currentComponentSelfGenerated13689"] = record;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn authored_successors_reconstruct_from_the_unchanged_historical_bodies() {
        let record = record();
        let bodies = super::super::fallthrough_source_generated::current_bodies();
        let entries = record["entries"].as_array().unwrap();
        assert_eq!(bodies.len(), entries.len());
        for (body, entry) in bodies.iter().zip(entries) {
            assert_eq!(
                successor_body(body, entry).as_deref(),
                entry["afterWholeUtf8"].as_str()
            );
            for changed in [
                format!("{body}\n"),
                body.replacen(BOUNDARY, "", 1),
                body.replacen(BOUNDARY, &format!("{BOUNDARY}{BOUNDARY}"), 1),
                body.replacen("__vize_component__", "AuthoredComponent", 1),
                entry["afterWholeUtf8"].as_str().unwrap().to_owned(),
            ] {
                assert_eq!(successor_body(&changed, entry), None);
            }
        }
    }
}
