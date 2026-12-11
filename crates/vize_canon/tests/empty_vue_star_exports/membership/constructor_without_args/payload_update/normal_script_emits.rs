//! Whole-source inverse for editor normal-script event ownership only.
use super::support;
use serde_json::{Value, json};
use std::fs;
fn record() -> Value {
    let bytes = fs::read(
        support::repository().join("tests/_fixtures/tooling/normal-script-emits-14651.json"),
    )
    .unwrap();
    assert_eq!(
        support::hash(&bytes),
        "e0dbae590c760dfb956184fd8203de0aa046223d03e71db388e63f9f5deb3478"
    );
    let record: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(record["schema"], "vize.normalScriptEmitsSource.v1");
    assert_eq!(
        record["credit"],
        json!({"compiled":false,"native":false,"performance":false})
    );
    record
}
pub(super) fn source_before(path: &str, current: String) -> String {
    let current = super::component_display_source::before(&support::repository(), path, current);
    let record = record();
    let Some(file) = record["files"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["path"] == path)
    else {
        return current;
    };
    if support::hash(current.as_bytes()) != file["after"]["sha256"] {
        return current;
    }
    assert_eq!(json!(current.len()), file["after"]["bytes"]);
    let mut previous = current;
    for hunk in file["hunks"].as_array().unwrap() {
        let after = hunk["after"].as_str().unwrap();
        assert_ne!(after, "");
        assert_eq!(previous.matches(after).count(), 1);
        previous = previous.replacen(after, hunk["before"].as_str().unwrap(), 1);
    }
    assert_eq!(json!(previous.len()), file["before"]["bytes"]);
    assert_eq!(support::hash(previous.as_bytes()), file["before"]["sha256"]);
    previous
}
#[test]
fn whole_images_restore_the_exact_original_and_mutations_never_gain_credit() {
    let record = record();
    for file in record["files"].as_array().unwrap() {
        let path = file["path"].as_str().unwrap();
        let current = super::component_display_source::read_before(&support::repository(), path);
        assert_eq!(support::hash(current.as_bytes()), file["after"]["sha256"]);
        let previous = source_before(path, current.clone());
        assert_eq!(support::hash(previous.as_bytes()), file["before"]["sha256"]);
        assert_eq!(source_before(path, previous.clone()), previous);
        for changed in [
            format!("{current}{current}"),
            current.replacen(file["hunks"][0]["after"].as_str().unwrap(), "", 1),
        ] {
            assert_eq!(source_before(path, changed.clone()), changed);
        }
    }
}
