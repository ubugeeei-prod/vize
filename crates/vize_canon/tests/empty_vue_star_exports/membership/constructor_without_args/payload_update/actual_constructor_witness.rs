//! Exact source custody; this does not establish compiled or native acceptance.
use super::support;
use serde_json::{Value, json};
use std::{fs, path::Path, sync::OnceLock};

const RECORD_SHA: &str = "a4bdc5153e504a5d95b4a0e2e7d56936b001443e162411326e9e441ca5debb45";
const PATHS: [&str; 8] = [
    "crates/vize_canon/src/virtual_ts/expressions.rs",
    "crates/vize_canon/src/virtual_ts/expressions/callback_prop_resolution.rs",
    "crates/vize_canon/src/virtual_ts/expressions/component_props.rs",
    "crates/vize_canon/src/virtual_ts/expressions/props_literal/prop_entry.rs",
    "crates/vize_canon/src/virtual_ts/scope/component_events/generic_inference.rs",
    "crates/vize_canon/src/virtual_ts/scope/component_events/generic_inference/bound_instance.rs",
    "crates/vize_canon/src/virtual_ts/expressions/constructor_inference.rs",
    "crates/vize_canon/src/virtual_ts/scope/component_events/generic_inference/bound_instance/arguments.rs",
];

fn authenticate(current: &str, identity: &Value) {
    assert_eq!(json!(current.len()), identity["bytes"]);
    assert_eq!(support::hash(current.as_bytes()), identity["sha256"]);
    assert_eq!(current, identity["wholeUtf8"].as_str().unwrap());
}

fn restore(current: &str, entry: &Value) -> String {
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
            "/../../tests/_fixtures/tooling/actual-constructor-witness-source.json"
        ));
        assert_eq!(support::hash(bytes), RECORD_SHA);
        let value: Value = serde_json::from_slice(bytes).unwrap();
        assert_eq!(value["schema"], "vize.actualConstructorWitnessSource.v1");
        assert_eq!(
            value["sourceRevision"],
            "958ac7edac810595d543622d77ba0c2e63fdc19d"
        );
        assert_eq!(
            value["sourceTree"],
            "abcc64e99ee38b69e2e8c36ea31a3a1a8d9fe9a8"
        );
        assert_eq!(
            value["credit"],
            json!({ "compiled": false, "native": false, "performance": false })
        );
        let files = value["files"].as_array().unwrap();
        let dependencies = value["physicalDependencies"].as_array().unwrap();
        assert_eq!(files.len(), 6);
        assert_eq!(dependencies.len(), 2);
        assert_eq!(files.len() + dependencies.len(), PATHS.len());
        for (entry, path) in files.iter().chain(dependencies).zip(PATHS) {
            assert_eq!(entry["path"], path);
            authenticate(
                entry["after"]["wholeUtf8"].as_str().unwrap(),
                &entry["after"],
            );
        }
        for (index, entry) in files.iter().enumerate() {
            assert_eq!(
                entry["beforeSourceRevision"],
                if index == 0 {
                    "a2eef55c2e3638a1c40c97d3d382b5c44ee97601"
                } else {
                    "cad189fefb1193629dfc7a22db633a3c3ba3e285"
                }
            );
            assert_eq!(
                restore(entry["after"]["wholeUtf8"].as_str().unwrap(), entry),
                entry["before"]["wholeUtf8"]
            );
        }
        for entry in dependencies {
            assert_eq!(entry["introduced"], true);
            assert!(entry.get("before").is_none());
        }
        let preserved = [
            (
                "tests/_fixtures/tooling/generic-bound-factory-source.json",
                "f6ab00d7a20c4316cceacda4179222462bcfafde05545262c852ac709f087850",
            ),
            (
                "tests/_fixtures/tooling/bound-constructor-context-source.json",
                "a520f29060ea066ae3000a5f4885a5c5219e8d3ef2dc31d2ad118bee75dead92",
            ),
            (
                "tests/_fixtures/tooling/generic-constructor-bound-emits.json",
                "40ab881132f2b8a0b6f897c212a41853d6b6dbff9fab776fc2c9913388223d1b",
            ),
        ];
        let entries = value["preservedSourceRecords"].as_array().unwrap();
        assert_eq!(entries.len(), preserved.len());
        for (entry, (path, sha)) in entries.iter().zip(preserved) {
            assert_eq!(*entry, json!({ "path": path, "sha256": sha }));
            assert_eq!(
                support::hash(&fs::read(support::repository().join(path)).unwrap()),
                sha
            );
        }
        value
    })
}

fn authenticate_physical_at(root: &Path) {
    super::landed_handler_composition::authenticate_compatibility(root);
    for entry in record()["files"]
        .as_array()
        .unwrap()
        .iter()
        .chain(record()["physicalDependencies"].as_array().unwrap())
    {
        let path = root.join(support::relative(entry["path"].as_str().unwrap()));
        assert!(fs::symlink_metadata(&path).unwrap().is_file());
        let current = super::landed_handler_composition::source_before_at(
            root,
            entry["path"].as_str().unwrap(),
            fs::read_to_string(path).unwrap(),
        );
        authenticate(&current, &entry["after"]);
    }
}

pub(super) fn source_before_at(root: &Path, path: &str, current: String) -> String {
    let current = super::landed_handler_composition::source_before_at(root, path, current);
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
            authenticate_physical_at(root);
            restore(&current, entry)
        }
        _ => current,
    }
}

pub(super) fn source_before(path: &str, current: String) -> String {
    source_before_at(&support::repository(), path, current)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_exact_complete_witness_images_restore_historical_sources() {
        authenticate_physical_at(&support::repository());
        for entry in record()["files"].as_array().unwrap() {
            let path = entry["path"].as_str().unwrap();
            let after = entry["after"]["wholeUtf8"].as_str().unwrap();
            assert_eq!(
                source_before(path, after.to_owned()),
                entry["before"]["wholeUtf8"]
            );
            assert_eq!(source_before("foreign.rs", after.to_owned()), after);
            let mut changed = vec![
                format!("{after}\n"),
                format!("{after}{after}"),
                "foreign".to_owned(),
                entry["before"]["wholeUtf8"].as_str().unwrap().to_owned(),
            ];
            for hunk in entry["hunks"].as_array().unwrap() {
                changed.push(after.replacen(hunk["after"].as_str().unwrap(), "", 1));
                changed.push(after.replacen(
                    hunk["after"].as_str().unwrap(),
                    hunk["before"].as_str().unwrap(),
                    1,
                ));
            }
            for image in changed {
                assert_eq!(source_before(path, image.clone()), image);
                assert!(std::panic::catch_unwind(|| restore(&image, entry)).is_err());
            }
        }
    }

    #[test]
    fn every_physical_owner_including_introduced_modules_is_required() {
        let root = std::env::temp_dir().join(format!(
            "vize-actual-constructor-witness-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let entries: Vec<_> = record()["files"]
            .as_array()
            .unwrap()
            .iter()
            .chain(record()["physicalDependencies"].as_array().unwrap())
            .collect();
        for entry in &entries {
            let path = root.join(entry["path"].as_str().unwrap());
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, entry["after"]["wholeUtf8"].as_str().unwrap()).unwrap();
        }
        authenticate_physical_at(&root);
        for entry in entries {
            let path = root.join(entry["path"].as_str().unwrap());
            let after = entry["after"]["wholeUtf8"].as_str().unwrap();
            for changed in ["foreign".to_owned(), format!("{after}\n")] {
                fs::write(&path, changed).unwrap();
                assert!(std::panic::catch_unwind(|| authenticate_physical_at(&root)).is_err());
            }
            fs::remove_file(&path).unwrap();
            assert!(std::panic::catch_unwind(|| authenticate_physical_at(&root)).is_err());
            fs::create_dir(&path).unwrap();
            assert!(std::panic::catch_unwind(|| authenticate_physical_at(&root)).is_err());
            fs::remove_dir(&path).unwrap();
            fs::write(path, after).unwrap();
            authenticate_physical_at(&root);
        }
        fs::remove_dir_all(root).unwrap();
    }
}
