//! Authenticate the shared usage contracts before frozen source custody.
use super::support;
use serde_json::{Value, json};
use std::fs;

const RECORD: &str = "tests/_fixtures/tooling/shared-usage-contracts.json";
const RECORD_SHA: &str = "bccc0ebe6c3af9059c2fbc4864a8ee3ba37b85b95365445f826928f741f31971";

fn record() -> Value {
    load(RECORD, RECORD_SHA, "vize.sharedUsageContractsSource.v1")
}

pub(super) fn load(path: &str, digest: &str, schema: &str) -> Value {
    let bytes = fs::read(support::source(path)).unwrap();
    assert_eq!(support::hash(&bytes), digest);
    let record: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(record["schema"], schema);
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
    let current = restore_source(&super::library_slot_inference::record(), path, current);
    restore_source(&record(), path, current)
}

fn restore_source(record: &Value, path: &str, current: String) -> String {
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
    let previous = restore_preamble(&super::library_slot_inference::record(), current);
    restore_preamble(&record(), &previous)
}

fn restore_preamble(record: &Value, current: &str) -> String {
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
    fn complete_sources_and_compiled_preambles_restore_only_the_shared_usage_contracts() {
        let inference = super::super::library_slot_inference::record();
        check_images(&inference, None);
        check_images(&record(), Some(&inference));
    }

    fn check_images(record: &Value, successor: Option<&Value>) {
        let mut images: Vec<(&Value, String)> = record["files"]
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| {
                let path = entry["path"].as_str().unwrap();
                let text = fs::read_to_string(support::source(path)).unwrap();
                (
                    entry,
                    match successor {
                        Some(next) => restore_source(next, path, text),
                        None => text,
                    },
                )
            })
            .collect();
        let preambles = record["compiledPreambles"].as_array().unwrap();
        assert_eq!(preambles.len(), 2);
        let preamble = |text: &str| match successor {
            Some(next) => restore_preamble(next, text),
            None => text.to_owned(),
        };
        images.push((
            &preambles[0],
            preamble(vize_typechecker::virtual_ts::SHARED_PREAMBLE_DTS),
        ));
        images.push((
            &preambles[1],
            preamble(vize_typechecker::virtual_ts::SHARED_PREAMBLE_STRICT_DTS),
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
