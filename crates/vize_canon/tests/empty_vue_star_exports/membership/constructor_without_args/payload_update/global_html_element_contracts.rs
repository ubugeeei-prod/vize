//! Authenticate the global HTMLElement helper successor before frozen source custody.
use super::support;
use serde_json::{Value, json};
use std::fs;

const RECORD: &str = "tests/_fixtures/tooling/global-html-element-contracts-14794.json";
const RECORD_SHA: &str = "c1ddb7f99e03f32fd8739346818f027c66c8c9dd2fcecec44e20119d480f97a3";

fn record() -> Value {
    let bytes = fs::read(support::repository().join(RECORD)).unwrap();
    assert_eq!(support::hash(&bytes), RECORD_SHA);
    let record: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(record["schema"], "vize.globalHtmlElementContractsSource.v1");
    assert_eq!(
        record["credit"],
        json!({ "compiled": false, "native": false, "performance": false })
    );
    record
}

fn restore(current: String, entry: &Value) -> String {
    assert_eq!(json!(current.len()), entry["after"]["bytes"]);
    assert_eq!(support::hash(current.as_bytes()), entry["after"]["sha256"]);
    let mut previous = current;
    for hunk in entry["hunks"].as_array().unwrap() {
        let after = hunk["after"].as_str().unwrap();
        assert_eq!(previous.matches(after).count(), 1);
        previous = previous.replacen(after, hunk["before"].as_str().unwrap(), 1);
    }
    assert_eq!(json!(previous.len()), entry["before"]["bytes"]);
    assert_eq!(
        support::hash(previous.as_bytes()),
        entry["before"]["sha256"]
    );
    previous
}

fn restore_if_current(current: String, entry: &Value) -> String {
    if support::hash(current.as_bytes()) == entry["after"]["sha256"] {
        restore(current, entry)
    } else {
        current
    }
}

pub(super) fn source_before(path: &str, current: String) -> String {
    let current = super::fallthrough_spread_values::source_before(path, current);
    let record = record();
    match record["files"]
        .as_array()
        .unwrap()
        .iter()
        .find(|entry| entry["path"] == path)
    {
        Some(entry) => restore_if_current(current, entry),
        None => current,
    }
}

pub(super) fn preamble_before(current: &str) -> String {
    let current = &super::fallthrough_spread_values::preamble_before(current);
    record()["compiledPreambles"]
        .as_array()
        .unwrap()
        .iter()
        .fold(current.to_owned(), restore_if_current)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn complete_sources_and_compiled_preambles_restore_only_the_global_html_element_layer() {
        let record = record();
        let mut images: Vec<(&Value, String)> = record["files"]
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| {
                let path = entry["path"].as_str().unwrap();
                (
                    entry,
                    super::super::fallthrough_spread_values::source_before(
                        path,
                        fs::read_to_string(support::repository().join(path)).unwrap(),
                    ),
                )
            })
            .collect();
        let preambles = record["compiledPreambles"].as_array().unwrap();
        assert_eq!(preambles.len(), 2);
        images.push((
            &preambles[0],
            super::super::fallthrough_spread_values::preamble_before(
                vize_canon::virtual_ts::SHARED_PREAMBLE_DTS,
            ),
        ));
        images.push((
            &preambles[1],
            super::super::fallthrough_spread_values::preamble_before(
                vize_canon::virtual_ts::SHARED_PREAMBLE_STRICT_DTS,
            ),
        ));
        for (entry, current) in images {
            assert_eq!(support::hash(current.as_bytes()), entry["after"]["sha256"]);
            let previous = restore(current.clone(), entry);
            assert_eq!(restore_if_current(previous.clone(), entry), previous);
            let first = entry["hunks"][0]["after"].as_str().unwrap();
            for malformed in [
                format!("{current}{current}"),
                current.replacen(first, "", 1),
                format!("{current}\n"),
            ] {
                assert_eq!(restore_if_current(malformed.clone(), entry), malformed);
                assert!(std::panic::catch_unwind(|| restore(malformed, entry)).is_err());
            }
        }
    }
}
