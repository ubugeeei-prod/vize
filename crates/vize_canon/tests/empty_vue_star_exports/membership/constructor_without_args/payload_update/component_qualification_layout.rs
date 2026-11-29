//! Exact physical module/declaration layout before the unchanged source history.
use super::support;
use serde_json::{Value, json};
use std::{fs, path::Path, sync::OnceLock};

const RECORD_SHA: &str = "262b9cc31c86874896ee49de7d653d8732e11128230f2cc4b8dfcbb087bb7def";
const PATHS: [&str; 6] = [
    "crates/vize_canon/src/virtual_ts/generated_names.rs",
    "crates/vize_canon/src/virtual_ts/generator.rs",
    "npm/cli/virtual-ts.d.ts",
    "npm/cli/virtual-ts.d.mts",
    "npm/cli/virtual-ts.d.cts",
    "npm/cli/package.json",
];
const DEPENDENCIES: [&str; 7] = [
    "crates/vize_canon/src/virtual_ts/generated_names/component_helpers.rs",
    "crates/vize_canon/src/virtual_ts/generated_names/tests.rs",
    "crates/vize_canon/src/virtual_ts/generator/name_bindings.rs",
    "npm/cli/virtual-ts-component-props.d.ts",
    "npm/cli/virtual-ts-component-props.d.cts",
    "npm/cli/scripts/component-usage-exports.ts",
    "npm/cli/scripts/generate-content-mapper-types.ts",
];

fn authenticate(text: &str, identity: &Value) {
    assert_eq!(json!(text.len()), identity["bytes"]);
    assert_eq!(support::hash(text.as_bytes()), identity["sha256"]);
    assert_eq!(text, identity["wholeUtf8"].as_str().unwrap());
}

fn is_after(current: &str, entry: &Value) -> bool {
    json!(current.len()) == entry["after"]["bytes"]
        && support::hash(current.as_bytes()) == entry["after"]["sha256"]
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
    static VALUE: OnceLock<Value> = OnceLock::new();
    VALUE.get_or_init(|| {
        let bytes = include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/tooling/component-intersection-qualification-layout-13689-source.json"));
        assert_eq!(support::hash(bytes), RECORD_SHA);
        let value: Value = serde_json::from_slice(bytes).unwrap();
        assert_eq!(value["schema"], "vize.componentIntersectionQualificationLayoutSource.v1");
        assert_eq!(value["issue"], 13689);
        assert_eq!(value["pullRequest"], 13912);
        assert_eq!(value["beforeSourceRevision"], "6a4cb592d6025390db3b1c7bb109566526aff3ea");
        assert_eq!(value["sourceRevision"], "9a0e34bd132d047293551c692c5163f658c50920");
        assert_eq!(value["credit"], json!({ "compiled": false, "native": false, "performance": false }));
        let files = value["files"].as_array().unwrap();
        let dependencies = value["physicalDependencies"].as_array().unwrap();
        assert_eq!(files.len(), PATHS.len());
        assert_eq!(dependencies.len(), DEPENDENCIES.len());
        for (entry, path) in files.iter().zip(PATHS) {
            assert_eq!(entry["path"], path);
            assert_eq!(restore(path, entry["after"]["wholeUtf8"].as_str().unwrap(), entry),
                entry["before"]["wholeUtf8"]);
        }
        for (entry, path) in dependencies.iter().zip(DEPENDENCIES) {
            assert_eq!(entry["path"], path);
            authenticate(entry["after"]["wholeUtf8"].as_str().unwrap(), &entry["after"]);
        }
        let preserved = value["preservedSourceRecords"].as_array().unwrap();
        assert_eq!(preserved.len(), 5);
        for previous in preserved {
            let bytes = fs::read(support::repository().join(
                support::relative(previous["path"].as_str().unwrap()))).unwrap();
            assert_eq!(support::hash(&bytes), previous["sha256"]);
        }
        value
    })
}

fn producer_record() -> &'static Value {
    static VALUE: OnceLock<Value> = OnceLock::new();
    VALUE.get_or_init(|| {
        let bytes = include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../tests/_fixtures/tooling/component-usage-producer-source.json"));
        assert_eq!(support::hash(bytes), "87e1f048291c04a61127db79ff879eaa8bff97bad4e28de817d7b9987230edc8");
        let value: Value = serde_json::from_slice(bytes).unwrap();
        assert_eq!(value["schema"], "vize.componentUsageProducerSource.v1");
        assert_eq!(value["beforeSourceRevision"], "6a4cb592d6025390db3b1c7bb109566526aff3ea");
        assert_eq!(value["sourceRevision"], "9a0e34bd132d047293551c692c5163f658c50920");
        assert_eq!(value["credit"], json!({ "compiled": false, "native": false, "performance": false }));
        assert_eq!(value["preservedLayoutRecord"], json!({ "path": "tests/_fixtures/tooling/component-intersection-qualification-layout-13689-source.json", "sha256": RECORD_SHA }));
        let entries = value["files"].as_array().unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0]["path"], "npm/cli/scripts/generate-content-mapper-types.ts");
        let physical = record()["physicalDependencies"].as_array().unwrap().iter().find(|owner| owner["path"] == entries[0]["path"]).unwrap();
        assert_eq!(entries[0]["after"], physical["after"]);
        assert_eq!(restore(entries[0]["path"].as_str().unwrap(), entries[0]["after"]["wholeUtf8"].as_str().unwrap(), &entries[0]), entries[0]["before"]["wholeUtf8"]);
        value
    })
}

/// Unknown and historical images still have to pass their existing owning gate.
pub(super) fn source_before(path: &str, current: String) -> String {
    match record()["files"]
        .as_array()
        .unwrap()
        .iter()
        .chain(producer_record()["files"].as_array().unwrap())
        .find(|entry| entry["path"] == path)
    {
        Some(entry) if is_after(&current, entry) => {
            authenticate_physical();
            restore(path, &current, entry)
        }
        _ => current,
    }
}

fn authenticate_physical_in(root: &Path) {
    for entry in record()["files"]
        .as_array()
        .unwrap()
        .iter()
        .chain(record()["physicalDependencies"].as_array().unwrap())
    {
        let path = root.join(support::relative(entry["path"].as_str().unwrap()));
        assert!(fs::symlink_metadata(&path).unwrap().is_file());
        authenticate(&fs::read_to_string(path).unwrap(), &entry["after"]);
    }
}

pub(super) fn authenticate_physical() {
    authenticate_physical_in(&support::repository());
}

pub(super) fn retain_provenance(manifest: &mut Value) {
    authenticate_physical();
    manifest["provenance"]["currentComponentIntersectionQualificationLayout"] = record().clone();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_layout_owners_restore_the_complete_predecessors() {
        authenticate_physical();
        for entry in record()["files"].as_array().unwrap() {
            let path = entry["path"].as_str().unwrap();
            let after = entry["after"]["wholeUtf8"].as_str().unwrap();
            let before = entry["before"]["wholeUtf8"].as_str().unwrap();
            assert_eq!(source_before(path, after.to_owned()), before);
            assert_eq!(source_before(path, before.to_owned()), before);
            assert_eq!(source_before("foreign.rs", after.to_owned()), after);
            for changed in [
                format!("{after}\n"),
                format!("{after}{after}"),
                after.replacen(entry["hunks"][0]["after"].as_str().unwrap(), "", 1),
                "foreign source".to_owned(),
            ] {
                assert_eq!(source_before(path, changed.clone()), changed);
                assert!(std::panic::catch_unwind(|| restore(path, &changed, entry)).is_err());
            }
        }
    }

    #[test]
    fn missing_or_modified_physical_owner_refuses() {
        let root = tempfile::tempdir().unwrap();
        let entries: Vec<_> = record()["files"]
            .as_array()
            .unwrap()
            .iter()
            .chain(record()["physicalDependencies"].as_array().unwrap())
            .collect();
        for entry in &entries {
            let path = root
                .path()
                .join(support::relative(entry["path"].as_str().unwrap()));
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, entry["after"]["wholeUtf8"].as_str().unwrap()).unwrap();
        }
        authenticate_physical_in(root.path());
        for entry in entries {
            let path = root
                .path()
                .join(support::relative(entry["path"].as_str().unwrap()));
            let after = entry["after"]["wholeUtf8"].as_str().unwrap();
            for changed in ["foreign source".to_owned(), format!("{after}\n")] {
                fs::write(&path, changed).unwrap();
                assert!(
                    std::panic::catch_unwind(|| authenticate_physical_in(root.path())).is_err()
                );
            }
            fs::remove_file(&path).unwrap();
            assert!(std::panic::catch_unwind(|| authenticate_physical_in(root.path())).is_err());
            fs::create_dir(&path).unwrap();
            assert!(std::panic::catch_unwind(|| authenticate_physical_in(root.path())).is_err());
            fs::remove_dir(&path).unwrap();
            fs::write(&path, after).unwrap();
            authenticate_physical_in(root.path());
        }
    }
    #[test]
    fn actual_sdk_producer_restores_exact_source_before_unchanged_forwarded_slots() {
        let entry = &producer_record()["files"][0];
        let path = entry["path"].as_str().unwrap();
        let current = fs::read_to_string(support::repository().join(path)).unwrap();
        assert_eq!(current.len(), 19851);
        let before = source_before(path, current.clone());
        assert_eq!(before.len(), 19675);
        assert_eq!(before, entry["before"]["wholeUtf8"]);
        let legacy = support::value("malformed-membership/forwarded-slot-exports-13420.json");
        let owner = legacy["files"]
            .as_array()
            .unwrap()
            .iter()
            .find(|owner| owner["path"] == path)
            .unwrap();
        authenticate(&before, &owner["after"]);
        for hunk in entry["hunks"].as_array().unwrap() {
            for changed in [
                current.replacen(hunk["after"].as_str().unwrap(), "", 1),
                current.replacen(
                    hunk["after"].as_str().unwrap(),
                    hunk["before"].as_str().unwrap(),
                    1,
                ),
            ] {
                assert_eq!(source_before(path, changed.clone()), changed);
                assert!(std::panic::catch_unwind(|| restore(path, &changed, entry)).is_err());
            }
        }
    }
}
