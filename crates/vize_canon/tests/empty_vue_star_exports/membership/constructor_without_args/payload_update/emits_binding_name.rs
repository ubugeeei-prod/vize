//! Invert the recorded `Emits` binding fix before older emitter custody.
use super::support;
use serde_json::{Value, json};
use std::fs;

const RECORD: &str = "tests/_fixtures/tooling/emits-binding-name.json";
const RECORD_SHA: &str = "95c532be41e1cec5e4900a3e7bc0b2d30a8d6c676e5a5fe40d084b55fa2e420c";

fn record() -> Value {
    let bytes = fs::read(support::repository().join(RECORD)).unwrap();
    assert_eq!(support::hash(&bytes), RECORD_SHA);
    let record: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(record["schema"], "vize.emitsBindingNameSource.v1");
    assert_eq!(
        record["credit"],
        json!({ "compiled": false, "native": false, "performance": false })
    );
    record
}

fn is_after(current: &str, file: &Value) -> bool {
    json!(current.len()) == file["after"]["bytes"]
        && support::hash(current.as_bytes()) == file["after"]["sha256"]
}

fn restore(current: String, file: &Value) -> String {
    assert!(is_after(&current, file));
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

pub(super) fn source_before(path: &str, current: String) -> String {
    let record = record();
    match record["files"]
        .as_array()
        .unwrap()
        .iter()
        .find(|file| file["path"] == path)
    {
        Some(file) if is_after(&current, file) => restore(current, file),
        _ => current,
    }
}

#[cfg(test)]
mod tests {
    use super::{is_after, record, restore, source_before, support};
    use std::fs;

    #[test]
    fn only_the_exact_recorded_producer_restores_its_predecessor() {
        let record = record();
        assert_eq!(record["files"].as_array().unwrap().len(), 1);
        let file = &record["files"][0];
        let path = file["path"].as_str().unwrap();
        let current = fs::read_to_string(support::repository().join(path)).unwrap();
        assert!(is_after(&current, file));
        let previous = source_before(path, current.clone());
        assert_eq!(support::hash(previous.as_bytes()), file["before"]["sha256"]);
        assert_eq!(source_before(path, previous.clone()), previous);
        assert_eq!(source_before("unrecorded.rs", current.clone()), current);

        let first = file["hunks"][0]["after"].as_str().unwrap();
        for mutated in [
            format!("{current}{current}"),
            current.replacen(first, "", 1),
            format!("{current}\n"),
        ] {
            assert_eq!(source_before(path, mutated.clone()), mutated);
            assert!(std::panic::catch_unwind(|| restore(mutated, file)).is_err());
        }
    }
}
