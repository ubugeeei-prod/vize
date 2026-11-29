//! Exact context plumbing before the unchanged bound-emits source record.
use super::support;
use serde_json::{Value, json};
use std::{fs, sync::OnceLock};

const RECORD_SHA: &str = "a520f29060ea066ae3000a5f4885a5c5219e8d3ef2dc31d2ad118bee75dead92";
const PATHS: [&str; 2] = [
    "crates/vize_canon/src/virtual_ts/scope/component_events/generic_inference.rs",
    "crates/vize_canon/src/virtual_ts/scope/component_events/generic_inference/bound_instance.rs",
];

fn authenticate(current: &str, identity: &Value) {
    assert_eq!(json!(current.len()), identity["bytes"]);
    assert_eq!(support::hash(current.as_bytes()), identity["sha256"]);
    assert_eq!(current, identity["wholeUtf8"].as_str().unwrap());
}

fn restore(path: &str, current: &str, entry: &Value) -> String {
    assert_eq!(entry["path"], path);
    authenticate(current, &entry["after"]);
    let mut previous = current.to_owned();
    for hunk in entry["hunks"].as_array().unwrap() {
        let after = hunk["after"].as_str().unwrap();
        let before = hunk["before"].as_str().unwrap();
        assert!(!before.is_empty() && !after.is_empty());
        assert_ne!(before, after);
        assert_eq!(previous.matches(after).count(), 1);
        previous = previous.replacen(after, before, 1);
    }
    authenticate(&previous, &entry["before"]);
    previous
}

fn record() -> &'static Value {
    static RECORD: OnceLock<Value> = OnceLock::new();
    RECORD.get_or_init(|| {
        let bytes = include_bytes!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/tooling/bound-constructor-context-source.json"
        ));
        assert_eq!(support::hash(bytes), RECORD_SHA);
        let value: Value = serde_json::from_slice(bytes).unwrap();
        assert_eq!(value["schema"], "vize.boundConstructorContextSource.v1");
        assert_eq!(
            value["beforeSourceRevision"],
            "c79bc96e1ae268dad32475821405d839085c4a57"
        );
        assert_eq!(
            value["sourceRevision"],
            "0375fbefe4342ad6a77a9cfa0cf5cc66978b4937"
        );
        assert_eq!(
            value["credit"],
            json!({ "compiled": false, "native": false, "performance": false })
        );
        let previous = fs::read(
            support::repository()
                .join("tests/_fixtures/tooling/generic-constructor-bound-emits.json"),
        )
        .unwrap();
        assert_eq!(
            support::hash(&previous),
            "40ab881132f2b8a0b6f897c212a41853d6b6dbff9fab776fc2c9913388223d1b"
        );
        let entries = value["files"].as_array().unwrap();
        assert_eq!(entries.len(), PATHS.len());
        for (entry, path) in entries.iter().zip(PATHS) {
            assert_eq!(entry["path"], path);
            assert_eq!(
                restore(path, entry["after"]["wholeUtf8"].as_str().unwrap(), entry),
                entry["before"]["wholeUtf8"]
            );
        }
        value
    })
}

fn authenticate_physical() {
    for entry in record()["files"].as_array().unwrap() {
        let path = support::repository().join(support::relative(entry["path"].as_str().unwrap()));
        assert!(fs::symlink_metadata(&path).unwrap().is_file());
        let current = super::generic_bound_factory::source_before(
            entry["path"].as_str().unwrap(),
            fs::read_to_string(path).unwrap(),
        );
        authenticate(&current, &entry["after"]);
    }
}

pub(super) fn source_before(path: &str, current: String) -> String {
    let current = super::generic_bound_factory::source_before(path, current);
    match record()["files"]
        .as_array()
        .unwrap()
        .iter()
        .find(|entry| entry["path"] == path)
    {
        Some(entry)
            if json!(current.len()) == entry["after"]["bytes"]
                && support::hash(current.as_bytes()) == entry["after"]["sha256"] =>
        {
            authenticate_physical();
            restore(path, &current, entry)
        }
        _ => current,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn actual_context_owners_restore_only_the_complete_predecessor_images() {
        authenticate_physical();
        for entry in record()["files"].as_array().unwrap() {
            let path = entry["path"].as_str().unwrap();
            let after = entry["after"]["wholeUtf8"].as_str().unwrap();
            assert_eq!(
                source_before(path, after.to_owned()),
                entry["before"]["wholeUtf8"]
            );
            assert_eq!(source_before("foreign.rs", after.to_owned()), after);
            for changed in [
                format!("{after}\n"),
                format!("{after}{after}"),
                after.replacen(entry["hunks"][0]["after"].as_str().unwrap(), "", 1),
                entry["before"]["wholeUtf8"].as_str().unwrap().to_owned(),
            ] {
                assert_eq!(source_before(path, changed.clone()), changed);
                assert!(std::panic::catch_unwind(|| restore(path, &changed, entry)).is_err());
            }
        }
    }
}
