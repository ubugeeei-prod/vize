//! Authenticate the installed SDK correction before older source custody.
use super::support;
use serde_json::{Value, json};
use std::fs;

fn record() -> Value {
    let bytes = fs::read(
        support::repository().join("tests/_fixtures/tooling/installed-wrapper-props-14187.json"),
    )
    .unwrap();
    assert_eq!(
        support::hash(&bytes),
        "44b89fdefcbd4406a4a55e08b64766d5e99cffd25f97a7bb972d2d250b9ad58b"
    );
    let record: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(record["schema"], "vize.installedWrapperPropsSource.v1");
    assert_eq!(record["issue"], 14187);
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
    let current = super::normal_script_emits::source_before(path, current);
    let current = super::native_content_mapper_launch::source_before(path, current);
    let current = super::extra_fallthrough_keys::source_before(path, current);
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
    fn exact_sdk_successors_restore_and_foreign_bytes_are_refused() {
        for file in record()["files"].as_array().unwrap() {
            let path = file["path"].as_str().unwrap();
            let current = super::super::native_content_mapper_launch::source_before(
                path,
                fs::read_to_string(support::dependency_owner(path)).unwrap(),
            );
            let current = super::super::extra_fallthrough_keys::source_before(path, current);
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
