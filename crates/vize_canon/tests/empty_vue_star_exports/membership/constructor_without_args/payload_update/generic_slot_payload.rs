//! Invert the #13239 generic-host slot payload (`$SlotCallbackProps` and the
//! direct `N extends keyof S` read) before older custody.
use super::support;
use serde_json::{Value, json};
use std::fs;

const RECORD: &str = "tests/_fixtures/tooling/generic-slot-payload-13239.json";
const RECORD_SHA: &str = "757bead9659fb95f54499946baf85ff4a129b7cab7ceb41dda195c734d30f1da";

fn record() -> Value {
    let bytes = fs::read(support::repository().join(RECORD)).unwrap();
    assert_eq!(support::hash(&bytes), RECORD_SHA);
    let record: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(record["schema"], "vize.genericSlotPayloadSource.v1");
    assert_eq!(record["issue"], 13239);
    assert_eq!(
        record["credit"],
        json!({ "compiled": false, "native": false, "performance": false })
    );
    record
}

fn is_after(current: &str, transition: &Value) -> bool {
    json!(current.len()) == transition["after"]["bytes"]
        && support::hash(current.as_bytes()) == transition["after"]["sha256"]
}

fn restore(current: &str, transition: &Value) -> String {
    assert!(is_after(current, transition));
    let mut previous = current.to_owned();
    for hunk in transition["hunks"].as_array().unwrap() {
        let after = hunk["after"].as_str().unwrap();
        assert_eq!(previous.matches(after).count(), 1);
        previous = previous.replacen(after, hunk["before"].as_str().unwrap(), 1);
    }
    assert_eq!(json!(previous.len()), transition["before"]["bytes"]);
    assert_eq!(
        support::hash(previous.as_bytes()),
        transition["before"]["sha256"]
    );
    previous
}

/// The pre-#13239 bytes of a recorded producer's current image. Older images
/// pass through; the layers below authenticate them.
pub(super) fn source_before(path: &str, current: String) -> String {
    let current = super::jsx_shared_helpers::source_before(path, current);
    let record = record();
    match record["files"]
        .as_array()
        .unwrap()
        .iter()
        .find(|file| file["path"] == path)
    {
        Some(file) if is_after(&current, file) => restore(&current, file),
        _ => current,
    }
}

/// A compiled preamble with the pre-#13239 slot payload. A preamble that does
/// not hold the current declarations exactly once passes.
pub(super) fn preamble_before(current: &str) -> String {
    let current = &super::jsx_shared_helpers::preamble_before(current);
    let hunk = &record()["files"][0]["hunks"][0];
    let after = hunk["after"].as_str().unwrap().trim_end();
    let before = hunk["before"].as_str().unwrap().trim_end();
    if current.matches(after).count() != 1 {
        return current.to_owned();
    }
    assert_eq!(current.matches(before).count(), 0);
    current.replacen(after, before, 1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recorded_producer_restores_its_exact_predecessor() {
        let record = record();
        for file in record["files"].as_array().unwrap() {
            let path = file["path"].as_str().unwrap();
            let current = super::super::contributor_template_contracts::source_before(
                path,
                fs::read_to_string(support::reviewed_source(path)).unwrap(),
            );
            assert!(is_after(&current, file), "{path}");
            let previous = source_before(path, current.clone());
            assert_eq!(support::hash(previous.as_bytes()), file["before"]["sha256"]);
            assert_eq!(source_before(path, previous.clone()), previous);
            let first = file["hunks"][0]["after"].as_str().unwrap();
            for mutated in [
                format!("{current}{current}"),
                current.replacen(first, "", 1),
            ] {
                assert_eq!(source_before(path, mutated.clone()), mutated);
                assert!(std::panic::catch_unwind(|| restore(&mutated, file)).is_err());
            }
        }
    }
}
