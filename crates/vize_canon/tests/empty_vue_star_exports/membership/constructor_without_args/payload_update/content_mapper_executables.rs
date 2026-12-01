//! Authenticate the content-mapper executable metadata before older manifest custody.
use super::support;
use serde_json::{Value, json};
use std::fs;

fn record() -> Value {
    let bytes = fs::read(
        support::repository()
            .join("tests/_fixtures/tooling/content-mapper-executable-manifest.json"),
    )
    .unwrap();
    assert_eq!(
        support::hash(&bytes),
        "efb7468c8de256283b5713824cc07fe8f3f163773c26d9f9387d7bfd3a3fd28c"
    );
    let record: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(record["schema"], "vize.contentMapperExecutableSource.v1");
    assert_eq!(
        record["credit"],
        json!({"compiled": false, "native": false, "performance": false})
    );
    record
}

fn restore(mut current: String, file: &Value) -> String {
    assert_eq!(json!(current.len()), file["after"]["bytes"]);
    assert_eq!(support::hash(current.as_bytes()), file["after"]["sha256"]);
    for hunk in file["hunks"].as_array().unwrap() {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_executable_manifest_restores_and_foreign_bytes_are_refused() {
        for file in record()["files"].as_array().unwrap() {
            let path = file["path"].as_str().unwrap();
            let current = fs::read_to_string(support::repository().join(path)).unwrap();
            let before = restore(current.clone(), file);
            assert_eq!(source_before(path, current.clone()), before);
            assert_eq!(source_before(path, before.clone()), before);
            for changed in [format!("{current}\n"), format!("{current}{current}")] {
                assert_eq!(source_before(path, changed.clone()), changed);
                assert!(std::panic::catch_unwind(|| restore(changed, file)).is_err());
            }
        }
    }
}
