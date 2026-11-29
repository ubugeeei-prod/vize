//! Exact functional source composition; historical native credit is not transferred.
use super::support;
use serde_json::{Value, json};
use std::{fs, path::Path, sync::OnceLock};

const RECORD_SHA: &str = "7fdefb3668975fffe7d72f566fa41b0173a22f867b1deffec754e22e85e0e1fd";
const PATHS: [&str; 3] = [
    "crates/vize_canon/src/virtual_ts/expressions.rs",
    "crates/vize_canon/src/virtual_ts/expressions/statements.rs",
    "crates/vize_canon/src/virtual_ts/expressions/statement_guard.rs",
];

fn authenticate(current: &str, expected: &Value) {
    assert_eq!(json!(current.len()), expected["bytes"]);
    assert_eq!(support::hash(current.as_bytes()), expected["sha256"]);
    assert_eq!(current, expected["wholeUtf8"].as_str().unwrap());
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
            "/../../tests/_fixtures/tooling/landed-handler-composition-source.json"
        ));
        assert_eq!(support::hash(bytes), RECORD_SHA);
        let value: Value = serde_json::from_slice(bytes).unwrap();
        assert_eq!(value["schema"], "vize.landedHandlerCompositionSource.v1");
        assert_eq!(
            value["beforeRevision"],
            "bc3582e5a7b4f1ac199e380dcf1fc9988de6746d"
        );
        assert_eq!(
            value["sourceRevision"],
            "9f0ab457e58653b6d91c97bd7805ab1f0e7cf270"
        );
        assert_eq!(
            value["sourceTree"],
            "0450d9fc870fa662f02f6080f00684276f0db1a4"
        );
        assert_eq!(
            value["credit"],
            json!({"compiled": false, "native": false, "performance": false})
        );
        let files = value["files"].as_array().unwrap();
        assert_eq!(files.len(), PATHS.len());
        for (entry, path) in files.iter().zip(PATHS) {
            assert_eq!(entry["path"], path);
            authenticate(
                entry["before"]["wholeUtf8"].as_str().unwrap(),
                &entry["before"],
            );
            assert_eq!(
                restore(entry["after"]["wholeUtf8"].as_str().unwrap(), entry),
                entry["before"]["wholeUtf8"]
            );
        }
        let preserved = value["preservedSourceRecords"].as_array().unwrap();
        assert_eq!(preserved.len(), 4);
        for entry in preserved {
            assert_eq!(
                support::hash(
                    &fs::read(support::repository().join(entry["path"].as_str().unwrap())).unwrap()
                ),
                entry["sha256"]
            );
        }
        value
    })
}

fn physical(root: &Path, entry: &Value) -> String {
    let path = root.join(support::relative(entry["path"].as_str().unwrap()));
    assert!(fs::symlink_metadata(&path).unwrap().is_file());
    fs::read_to_string(path).unwrap()
}

pub(super) fn authenticate_compatibility(root: &Path) {
    let entries = record()["files"].as_array().unwrap();
    if entries[1..].iter().all(|entry| {
        fs::symlink_metadata(root.join(support::relative(entry["path"].as_str().unwrap())))
            .is_err_and(|error| error.kind() == std::io::ErrorKind::NotFound)
    }) {
        return;
    }
    if entries.iter().all(|entry| {
        let path = root.join(support::relative(entry["path"].as_str().unwrap()));
        fs::symlink_metadata(&path).is_ok_and(|metadata| metadata.is_file())
            && fs::read_to_string(path)
                .is_ok_and(|text| text == entry["before"]["wholeUtf8"].as_str().unwrap())
    }) {
        return;
    }
    authenticate_physical(root);
}

fn authenticate_physical(root: &Path) {
    for entry in record()["files"].as_array().unwrap() {
        authenticate(&physical(root, entry), &entry["after"]);
    }
}

pub(super) fn source_before_at(root: &Path, path: &str, current: String) -> String {
    match record()["files"]
        .as_array()
        .unwrap()
        .iter()
        .find(|entry| entry["path"] == path)
    {
        Some(entry) if support::hash(current.as_bytes()) == entry["after"]["sha256"] => {
            authenticate_physical(root);
            restore(&current, entry)
        }
        _ => current,
    }
}
