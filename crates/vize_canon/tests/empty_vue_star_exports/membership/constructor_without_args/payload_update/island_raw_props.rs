//! Invert the island raw-props guard before frozen source custody.
use super::support;
use serde_json::{Value, json};
use std::fs;

const RECORD: &str = "tests/_fixtures/tooling/island-raw-props.json";
const RECORD_SHA: &str = "7d22f5e45d073cd2c46b18524e8f3283be73cf7d220e8b4a4c17add55933afa6";

fn record() -> Value {
    let bytes = fs::read(support::repository().join(RECORD)).unwrap();
    assert_eq!(support::hash(&bytes), RECORD_SHA);
    let record: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(record["schema"], "vize.islandRawPropsSource.v1");
    assert_eq!(
        record["credit"],
        json!({ "compiled": false, "native": false, "performance": false })
    );
    record
}

fn restore(current: String, file: &Value) -> String {
    assert_eq!(json!(current.len()), file["after"]["bytes"]);
    let mut previous = current;
    for hunk in file["hunks"].as_array().unwrap() {
        let after = hunk["after"].as_str().unwrap();
        assert_eq!(previous.matches(after).count(), 1);
        previous = previous.replacen(after, hunk["before"].as_str().unwrap(), 1);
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

/// The pre-rewrite bytes of a recorded helper's current image. Older images
/// pass through; the layers below authenticate them.
pub(super) fn source_before(path: &str, current: String) -> String {
    let current = super::wrapper_props::source_before(path, current);
    let current = super::jsx_required_keys::source_before(path, current);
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

/// A compiled shared preamble with this layer removed.
pub(super) fn preamble_before(current: &str) -> String {
    let current = super::wrapper_props::preamble_before(current);
    let current = super::jsx_required_keys::preamble_before(&current);
    let record = record();
    record["compiledPreambles"]
        .as_array()
        .unwrap()
        .iter()
        .fold(current, |current, file| restore_if_current(current, file))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recorded_helpers_and_compiled_preambles_restore_their_exact_predecessors() {
        let record = record();
        let mut images: Vec<(&Value, String)> = record["files"]
            .as_array()
            .unwrap()
            .iter()
            .map(|file| {
                let path = file["path"].as_str().unwrap();
                let current = super::super::wrapper_props::source_before(
                    path,
                    fs::read_to_string(support::repository().join(path)).unwrap(),
                );
                (file, current)
            })
            .collect();
        let preambles = record["compiledPreambles"].as_array().unwrap();
        assert_eq!(
            preambles
                .iter()
                .map(|file| file["path"].as_str().unwrap())
                .collect::<Vec<_>>(),
            [
                "vize_canon::virtual_ts::SHARED_PREAMBLE_DTS",
                "vize_canon::virtual_ts::SHARED_PREAMBLE_STRICT_DTS",
            ]
        );
        images.push((
            &preambles[0],
            // The newer required-key layer is peeled first.
            super::super::jsx_required_keys::preamble_before(
                &super::super::wrapper_props::preamble_before(
                    vize_canon::virtual_ts::SHARED_PREAMBLE_DTS,
                ),
            ),
        ));
        images.push((
            &preambles[1],
            super::super::jsx_required_keys::preamble_before(
                &super::super::wrapper_props::preamble_before(
                    vize_canon::virtual_ts::SHARED_PREAMBLE_STRICT_DTS,
                ),
            ),
        ));
        for (file, current) in images {
            assert_eq!(support::hash(current.as_bytes()), file["after"]["sha256"]);
            let previous = restore_if_current(current.clone(), file);
            assert_eq!(support::hash(previous.as_bytes()), file["before"]["sha256"]);
            assert_eq!(restore_if_current(previous.clone(), file), previous);
            let first = file["hunks"][0]["after"].as_str().unwrap();
            for mutated in [
                format!("{current}{current}"),
                current.replacen(first, "", 1),
            ] {
                assert_eq!(restore_if_current(mutated.clone(), file), mutated);
                assert!(std::panic::catch_unwind(|| restore(mutated, file)).is_err());
            }
        }
    }
}
