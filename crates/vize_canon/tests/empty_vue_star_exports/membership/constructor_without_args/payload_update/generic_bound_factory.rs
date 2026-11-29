//! Exact generic factory composition before unchanged bound-context custody.
use super::support;
use serde_json::{Value, json};
use std::{fs, sync::OnceLock};

const RECORD_SHA: &str = "f6ab00d7a20c4316cceacda4179222462bcfafde05545262c852ac709f087850";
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
            "/../../tests/_fixtures/tooling/generic-bound-factory-source.json"
        ));
        assert_eq!(support::hash(bytes), RECORD_SHA);
        let value: Value = serde_json::from_slice(bytes).unwrap();
        assert_eq!(value["schema"], "vize.genericBoundFactorySource.v1");
        assert_eq!(
            value["beforeSourceRevision"],
            "47a3407757db9d0809eedd4c0b92872a7c87ae45"
        );
        assert_eq!(
            value["sourceRevision"],
            "d60b8f8b9e8ff76bf392e2747a49195e911c8428"
        );
        assert_eq!(
            value["credit"],
            json!({ "compiled": false, "native": false, "performance": false })
        );
        let predecessors = [
            (
                "tests/_fixtures/tooling/bound-constructor-context-source.json",
                "a520f29060ea066ae3000a5f4885a5c5219e8d3ef2dc31d2ad118bee75dead92",
            ),
            (
                "tests/_fixtures/tooling/generic-constructor-bound-emits.json",
                "40ab881132f2b8a0b6f897c212a41853d6b6dbff9fab776fc2c9913388223d1b",
            ),
        ];
        assert_eq!(
            value["preservedSourceRecords"].as_array().unwrap().len(),
            predecessors.len()
        );
        for (entry, (path, sha)) in value["preservedSourceRecords"]
            .as_array()
            .unwrap()
            .iter()
            .zip(predecessors)
        {
            assert_eq!(*entry, json!({ "path": path, "sha256": sha }));
            assert_eq!(
                support::hash(&fs::read(support::repository().join(path)).unwrap()),
                sha
            );
        }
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

fn authenticate_physical_at(root: &std::path::Path) {
    for entry in record()["files"].as_array().unwrap() {
        let path = root.join(support::relative(entry["path"].as_str().unwrap()));
        assert!(fs::symlink_metadata(&path).unwrap().is_file());
        let current = super::actual_constructor_witness::source_before_at(
            root,
            entry["path"].as_str().unwrap(),
            fs::read_to_string(path).unwrap(),
        );
        authenticate(&current, &entry["after"]);
    }
}

fn authenticate_physical() {
    authenticate_physical_at(&support::repository());
}

pub(super) fn source_before(path: &str, current: String) -> String {
    let current = super::actual_constructor_witness::source_before(path, current);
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
    fn actual_factory_owner_restores_only_its_complete_predecessor_image() {
        authenticate_physical();
        for entry in record()["files"].as_array().unwrap() {
            let path = entry["path"].as_str().unwrap();
            let after = entry["after"]["wholeUtf8"].as_str().unwrap();
            assert_eq!(
                source_before(path, after.to_owned()),
                entry["before"]["wholeUtf8"]
            );
            assert_eq!(source_before("foreign.rs", after.to_owned()), after);
            let mut changed_images = vec![
                format!("{after}\n"),
                format!("{after}{after}"),
                after.replacen(entry["hunks"][0]["after"].as_str().unwrap(), "", 1),
                entry["before"]["wholeUtf8"].as_str().unwrap().to_owned(),
            ];
            for hunk in entry["hunks"].as_array().unwrap() {
                changed_images.push(after.replacen(hunk["after"].as_str().unwrap(), "", 1));
            }
            for changed in changed_images {
                assert_eq!(source_before(path, changed.clone()), changed);
                assert!(std::panic::catch_unwind(|| restore(path, &changed, entry)).is_err());
            }
        }
    }

    #[test]
    fn physical_factory_owner_never_substitutes_missing_or_foreign_source() {
        let root = std::env::temp_dir().join(format!(
            "vize-bound-factory-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let entry = &record()["files"][0];
        let path = root.join(entry["path"].as_str().unwrap());
        for owner in record()["files"].as_array().unwrap() {
            let owner_path = root.join(owner["path"].as_str().unwrap());
            fs::create_dir_all(owner_path.parent().unwrap()).unwrap();
            fs::write(owner_path, owner["after"]["wholeUtf8"].as_str().unwrap()).unwrap();
        }
        let after = entry["after"]["wholeUtf8"].as_str().unwrap();
        authenticate_physical_at(&root);
        for changed in [
            "foreign".to_owned(),
            format!("{after}\n"),
            entry["before"]["wholeUtf8"].as_str().unwrap().to_owned(),
        ] {
            fs::write(&path, changed).unwrap();
            assert!(std::panic::catch_unwind(|| authenticate_physical_at(&root)).is_err());
        }
        fs::remove_file(&path).unwrap();
        assert!(std::panic::catch_unwind(|| authenticate_physical_at(&root)).is_err());
        fs::create_dir(&path).unwrap();
        assert!(std::panic::catch_unwind(|| authenticate_physical_at(&root)).is_err());
        fs::remove_dir_all(root).unwrap();
    }
}
