//! Remove only the authenticated shared-instance addition before older custody.
use super::support;
use serde_json::{Value, json};
use std::fs;

const RECORD: &str = "tests/_fixtures/tooling/instance-props-sharing/source-transition.json";

fn record() -> Value {
    let bytes = fs::read(support::repository().join(RECORD)).unwrap();
    assert_eq!(
        support::hash(&bytes),
        "eb17a4c088d98104b62a183c93d1f21fbc76c6fba0ac7191b318638bf1f7a030"
    );
    let record: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(record["schema"], "vize.sharedInstancePropsSource.v1");
    assert_eq!(
        record["credit"],
        json!({"compiled": false, "native": false, "performance": false})
    );
    record
}

fn restore(mut current: String, file: &Value) -> String {
    assert_eq!(json!(current.len()), file["after"]["bytes"]);
    assert_eq!(support::hash(current.as_bytes()), file["after"]["sha256"]);
    for hunk in file["hunks"].as_array().unwrap().iter().rev() {
        let after = hunk["after"].as_str().unwrap();
        assert!(!after.is_empty());
        assert_eq!(current.matches(after).count(), 1);
        current = current.replacen(after, hunk["before"].as_str().unwrap(), 1);
    }
    assert_eq!(json!(current.len()), file["before"]["bytes"]);
    assert_eq!(support::hash(current.as_bytes()), file["before"]["sha256"]);
    current
}

pub(super) fn source_before(path: &str, current: String) -> String {
    let current = super::jsx_required_keys::source_before(path, current);
    let record = record();
    match record["files"]
        .as_array()
        .unwrap()
        .iter()
        .find(|file| file["path"] == path)
    {
        Some(file) if support::hash(current.as_bytes()) == file["after"]["sha256"] => {
            restore(current, file)
        }
        _ => current,
    }
}

pub(super) fn preamble_before(current: &str) -> String {
    let current = &super::jsx_required_keys::preamble_before(current);
    if !current.contains("$UsageInstanceProps<") {
        return current.to_owned();
    }
    let record = record();
    let addition = record["preambleAddition"].as_str().unwrap();
    assert_eq!(current.matches(addition).count(), 1);
    current.replacen(addition, "", 1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recorded_sources_restore_frozen_bytes_and_refuse_unrelated_mutations() {
        for file in record()["files"].as_array().unwrap() {
            let path = file["path"].as_str().unwrap();
            let current = fs::read_to_string(support::repository().join(path)).unwrap();
            // The newer required-key layer is peeled first.
            let current = super::super::jsx_required_keys::source_before(path, current);
            let previous = restore(current.clone(), file);
            let frozen = if path == "npm/cli/package.json" {
                support::repository()
                    .join("tests/_fixtures/tooling/instance-props-sharing/package-before.json.txt")
            } else {
                support::reviewed_source(path)
            };
            assert_eq!(previous, fs::read_to_string(frozen).unwrap());
            assert_eq!(source_before(path, current.clone()), previous);
            assert_eq!(source_before(path, previous.clone()), previous);
            for changed in [format!("{current}\n"), format!("{current}{current}")] {
                assert!(std::panic::catch_unwind(|| restore(changed, file)).is_err());
            }
        }
    }

    #[test]
    fn both_compiled_preambles_remove_exactly_the_two_new_predicates() {
        let record = record();
        let addition = record["preambleAddition"].as_str().unwrap();
        for current in [
            vize_canon::virtual_ts::SHARED_PREAMBLE_DTS,
            vize_canon::virtual_ts::SHARED_PREAMBLE_STRICT_DTS,
        ]
        .into_iter()
        .enumerate()
        {
            let (index, current) = current;
            let current = &super::super::jsx_required_keys::preamble_before(current);
            let previous = preamble_before(current);
            assert_eq!(current.len() - previous.len(), addition.len());
            let expected = &record["preamblePredecessors"][index];
            assert_eq!(json!(previous.len()), expected["bytes"]);
            assert_eq!(support::hash(previous.as_bytes()), expected["sha256"]);
            assert_eq!(preamble_before(&previous), previous);
            assert!(
                std::panic::catch_unwind(|| preamble_before(&format!("{current}{addition}")))
                    .is_err()
            );
        }
    }
}
