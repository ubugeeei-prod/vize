//! Peel the exact #14306 source images before the immutable listener layer.
use super::support;
use serde_json::{Value, json};
use std::fs;

const RECORD: &str = "tests/_fixtures/tooling/generic-functional-props-14306.json";
const RECORD_SHA: &str = "a98d3780794081729692bec857972105e888e430181a478443423d1726105161";

fn record() -> Value {
    let bytes = fs::read(support::repository().join(RECORD)).unwrap();
    assert_eq!(support::hash(&bytes), RECORD_SHA);
    let record: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(record["schema"], "vize.genericFunctionalPropsSource.v1");
    assert_eq!(
        record["credit"],
        json!({"compiled": false, "native": false, "performance": false})
    );
    assert_eq!(
        record["source"],
        json!({
            "before": "c773ec34518e1eb325a48efa28cb49c8394ec1e9",
            "after": "9d4c24ab2ec8491497ca9dfb966deff4240e0c22",
        })
    );
    assert_eq!(
        record["observation"]["capturedAt"],
        json!({
            "source": "5907c9bd575c8a73b1c1c29c4b46379de3410d51",
            "runId": 46924847118_u64,
            "sourceUri": "https://github.com/ubugeeei-prod/vize/actions/runs/46924847118",
        })
    );
    let closure = &record["observation"]["unchangedConstantClosure"];
    assert_eq!(
        closure["sourceBefore"],
        record["observation"]["capturedAt"]["source"]
    );
    assert_eq!(closure["sourceAfter"], record["source"]["after"]);
    record
}

fn restore(current: String, file: &Value) -> String {
    assert_eq!(support::hash(current.as_bytes()), file["after"]["sha256"]);
    assert_eq!(json!(current.len()), file["after"]["bytes"]);
    let mut previous = current;
    for hunk in file["hunks"].as_array().unwrap() {
        let after = hunk["after"].as_str().unwrap();
        let before = hunk["before"].as_str().unwrap();
        assert!(!after.is_empty() && !before.is_empty());
        assert_eq!(previous.matches(after).count(), 1);
        previous = previous.replacen(after, before, 1);
    }
    assert_eq!(json!(previous.len()), file["before"]["bytes"]);
    assert_eq!(support::hash(previous.as_bytes()), file["before"]["sha256"]);
    previous
}

fn restore_if_current(current: String, file: &Value) -> String {
    if support::hash(current.as_bytes()) == file["after"]["sha256"] {
        restore(current, file)
    } else {
        current
    }
}

pub(super) fn source_before(path: &str, current: String) -> String {
    let record = record();
    match record["files"]
        .as_array()
        .unwrap()
        .iter()
        .find(|file| file["path"] == path)
    {
        Some(file) => restore_if_current(current, file),
        None => current,
    }
}

pub(super) fn preamble_before(current: &str) -> String {
    let record = record();
    record["compiledPreambles"]
        .as_array()
        .unwrap()
        .iter()
        .fold(current.to_owned(), restore_if_current)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn complete_source_images_restore_exact_predecessors_and_refuse_foreign_bytes() {
        let record = record();
        assert_eq!(record["files"].as_array().unwrap().len(), 8);
        for file in record["files"].as_array().unwrap() {
            let path = file["path"].as_str().unwrap();
            let current = fs::read_to_string(support::repository().join(path)).unwrap();
            assert_eq!(support::hash(current.as_bytes()), file["after"]["sha256"]);
            let previous = source_before(path, current.clone());
            assert_eq!(support::hash(previous.as_bytes()), file["before"]["sha256"]);
            assert_eq!(source_before(path, previous.clone()), previous);
            let first = file["hunks"][0]["after"].as_str().unwrap();
            for changed in [
                format!("{current}\n"),
                format!("{current}{current}"),
                current.replacen(first, "", 1),
            ] {
                assert_eq!(source_before(path, changed.clone()), changed);
                assert!(std::panic::catch_unwind(|| restore(changed, file)).is_err());
            }
        }
    }

    #[test]
    fn actual_compiled_preambles_reconstruct_both_immutable_listener_images() {
        let record = record();
        // These are source-identity witnesses, not a replacement for the real
        // compiled constants asserted below after the final native build.
        for file in record["observation"]["unchangedConstantClosure"]["files"]
            .as_array()
            .unwrap()
        {
            let bytes =
                fs::read(support::repository().join(file["path"].as_str().unwrap())).unwrap();
            assert_eq!(json!(bytes.len()), file["bytes"]);
            assert_eq!(support::hash(&bytes), file["sha256"]);
        }
        let predecessor: Value = serde_json::from_slice(
            &fs::read(
                support::repository().join("tests/_fixtures/tooling/component-listener-keys.json"),
            )
            .unwrap(),
        )
        .unwrap();
        let entries = record["compiledPreambles"].as_array().unwrap();
        assert_eq!(entries.len(), 2);
        for (index, current) in [
            vize_canon::virtual_ts::SHARED_PREAMBLE_DTS,
            vize_canon::virtual_ts::SHARED_PREAMBLE_STRICT_DTS,
        ]
        .into_iter()
        .enumerate()
        {
            let file = &entries[index];
            assert_eq!(file["capturedAt"], record["observation"]["capturedAt"]);
            assert_eq!(
                file["before"],
                predecessor["compiledPreambles"][index]["after"]
            );
            assert_eq!(json!(current.len()), file["after"]["bytes"]);
            assert_eq!(support::hash(current.as_bytes()), file["after"]["sha256"]);
            let previous = preamble_before(current);
            assert_eq!(support::hash(previous.as_bytes()), file["before"]["sha256"]);
            assert_eq!(preamble_before(&previous), previous);
            assert!(std::panic::catch_unwind(|| restore(format!("{current}\n"), file)).is_err());
        }
    }
}
