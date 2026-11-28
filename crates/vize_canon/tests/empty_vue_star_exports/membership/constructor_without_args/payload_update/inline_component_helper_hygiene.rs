//! Authenticate the inline-helper hygiene successor before the pinned #13689 image.
use super::support;
use serde_json::{Value, json};
use std::{fs, path::Path, sync::OnceLock};

const RECORD_SHA: &str = "eb6e17bdef7f08a3c3ccdb1ed9a75a05b7add7ba04de97ec2796113968ebbf8c";
const PREDECESSOR_SHA: &str = "1ddef17b8bda2365094b945b14cb9a9257f8b734894f21b87c5b2d0341723e22";
const PATHS: [&str; 5] = [
    "crates/vize_canon/src/virtual_ts/generated_names.rs",
    "crates/vize_canon/src/virtual_ts/generator.rs",
    "crates/vize_canon/src/virtual_ts/helpers/hygiene.rs",
    "crates/vize_canon/src/virtual_ts/scope/component_prop_checker/check_helpers.rs",
    "crates/vize_canon/src/virtual_ts/expressions/constructor_instance.rs",
];
const PREAMBLES: [&str; 2] = ["compiledPreamble", "compiledStrictPreamble"];

fn authenticate(text: &str, identity: &Value) {
    assert_eq!(json!(text.len()), identity["bytes"]);
    assert_eq!(support::hash(text.as_bytes()), identity["sha256"]);
    if let Some(whole) = identity["wholeUtf8"].as_str() {
        assert_eq!(text, whole);
    }
}

fn is_after(text: &str, entry: &Value) -> bool {
    json!(text.len()) == entry["after"]["bytes"]
        && support::hash(text.as_bytes()) == entry["after"]["sha256"]
}

fn record() -> &'static Value {
    static RECORD: OnceLock<Value> = OnceLock::new();
    RECORD.get_or_init(|| {
        let bytes = include_bytes!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/tooling/inline-component-helper-hygiene-13689-source.json"
        ));
        assert_eq!(support::hash(bytes), RECORD_SHA);
        let record: Value = serde_json::from_slice(bytes).unwrap();
        assert_eq!(
            record["schema"],
            "vize.inlineComponentHelperHygieneSource.v1"
        );
        assert_eq!(record["issue"], 13689);
        assert_eq!(record["pullRequest"], 13912);
        assert_eq!(
            record["beforeSourceRevision"],
            "d4e5e72734f4e7a5af49d7a1b1839a2ce8af47a6"
        );
        assert_eq!(
            record["sourceRevision"],
            "7f328665ef415687fdc4705c88fd1321ce4f18e7"
        );
        assert_eq!(
            record["credit"],
            json!({ "compiled": false, "native": false, "performance": false })
        );
        assert_eq!(
            record["physicalFilesRole"],
            "exact-five-owner-inline-component-helper-hygiene-successor"
        );
        assert_eq!(
            record["predecessorSourceRecord"],
            json!({
                "path": "tests/_fixtures/tooling/component-intersection-props-13689-source.json",
                "sha256": PREDECESSOR_SHA,
                "sourceRevision": "7e06698e13722c1550ef7202d494fa3331c586f3",
            })
        );
        let predecessor_bytes = include_bytes!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/tooling/component-intersection-props-13689-source.json"
        ));
        assert_eq!(support::hash(predecessor_bytes), PREDECESSOR_SHA);
        let predecessor: Value = serde_json::from_slice(predecessor_bytes).unwrap();
        assert_eq!(
            predecessor["sourceRevision"],
            record["predecessorSourceRecord"]["sourceRevision"]
        );
        let files = record["files"].as_array().unwrap();
        assert_eq!(files.len(), PATHS.len());
        for (entry, path) in files.iter().zip(PATHS) {
            assert_eq!(entry["path"], path);
            let before = entry["before"]["wholeUtf8"].as_str().unwrap();
            let after = entry["after"]["wholeUtf8"].as_str().unwrap();
            assert_ne!(before, after);
            authenticate(before, &entry["before"]);
            authenticate(after, &entry["after"]);
            assert!(!entry["hunks"].as_array().unwrap().is_empty());
            for hunk in entry["hunks"].as_array().unwrap() {
                let old = hunk["before"].as_str().unwrap();
                let new = hunk["after"].as_str().unwrap();
                assert!(!old.is_empty() && !new.is_empty());
                assert_ne!(old, new);
                assert_eq!(before.matches(old).count(), 1);
                assert_eq!(after.matches(new).count(), 1);
            }
            if let Some(previous) = predecessor["files"]
                .as_array()
                .unwrap()
                .iter()
                .find(|previous| previous["path"] == path)
            {
                assert_eq!(entry["before"], previous["after"]);
            }
        }
        let preambles = record["unchangedCompiledPreambles"].as_array().unwrap();
        assert_eq!(preambles.len(), PREAMBLES.len());
        for (identity, key) in preambles.iter().zip(PREAMBLES) {
            let previous = &predecessor[key];
            assert_eq!(
                identity,
                &json!({
                    "path": previous["path"],
                    "bytes": previous["after"]["bytes"],
                    "sha256": previous["after"]["sha256"],
                })
            );
        }
        record
    })
}

fn restore(path: &str, current: &str, entry: &Value) -> String {
    assert_eq!(entry["path"], path);
    authenticate(current, &entry["after"]);
    let mut previous = current.to_owned();
    for hunk in entry["hunks"].as_array().unwrap() {
        let after = hunk["after"].as_str().unwrap();
        assert_eq!(previous.matches(after).count(), 1);
        previous = previous.replacen(after, hunk["before"].as_str().unwrap(), 1);
    }
    authenticate(&previous, &entry["before"]);
    previous
}

/// The exact new successor is normalized before the unchanged #13689 inverse.
/// Older images remain subject to their existing historical authentication.
pub(super) fn source_before(path: &str, current: String) -> String {
    let current = super::summary_component_helper_hygiene::source_before(path, current);
    match record()["files"]
        .as_array()
        .unwrap()
        .iter()
        .find(|entry| entry["path"] == path)
    {
        Some(entry) if is_after(&current, entry) => restore(path, &current, entry),
        _ => current,
    }
}

fn authenticate_physical_in(root: &Path) {
    for entry in record()["files"].as_array().unwrap() {
        let relative = entry["path"].as_str().unwrap();
        let path = root.join(support::relative(relative));
        assert!(fs::symlink_metadata(&path).unwrap().is_file());
        let current = fs::read_to_string(path).unwrap();
        let previous = super::summary_component_helper_hygiene::source_before(relative, current);
        authenticate(&previous, &entry["after"]);
    }
}

/// Admit only the actual five physical successor owners, never frozen fallbacks.
pub(super) fn authenticate_physical() {
    // Admit the actual summary-only successor before retaining the unchanged
    // inline-helper identities on its exact normalized predecessor image.
    super::summary_component_helper_hygiene::authenticate_physical();
    authenticate_physical_in(&support::repository());
    for (actual, identity) in [
        (
            vize_canon::virtual_ts::SHARED_PREAMBLE_DTS,
            &record()["unchangedCompiledPreambles"][0],
        ),
        (
            vize_canon::virtual_ts::SHARED_PREAMBLE_STRICT_DTS,
            &record()["unchangedCompiledPreambles"][1],
        ),
    ] {
        authenticate(actual, identity);
    }
}

pub(super) fn retain_provenance(manifest: &mut Value) {
    authenticate_physical();
    manifest["provenance"]["currentInlineComponentHelperHygieneUpdate"] = record().clone();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn actual_successor_restores_the_pinned_predecessor_and_round_trips_every_byte() {
        authenticate_physical();
        for entry in record()["files"].as_array().unwrap() {
            let path = entry["path"].as_str().unwrap();
            let actual = fs::read_to_string(support::repository().join(path)).unwrap();
            let actual =
                super::super::summary_component_helper_hygiene::source_before(path, actual);
            let previous = source_before(path, actual.clone());
            assert_eq!(previous, entry["before"]["wholeUtf8"]);
            let mut round_trip = previous.clone();
            for hunk in entry["hunks"].as_array().unwrap().iter().rev() {
                let before = hunk["before"].as_str().unwrap();
                assert_eq!(round_trip.matches(before).count(), 1);
                round_trip = round_trip.replacen(before, hunk["after"].as_str().unwrap(), 1);
            }
            assert_eq!(round_trip, actual);
            assert_eq!(source_before(path, previous.clone()), previous);
            assert_eq!(source_before("other.rs", actual.clone()), actual);
        }
        let mut manifest = json!({ "provenance": { "existing": "unchanged" } });
        retain_provenance(&mut manifest);
        assert_eq!(manifest["provenance"]["existing"], "unchanged");
        assert_eq!(
            manifest["provenance"]["currentInlineComponentHelperHygieneUpdate"],
            *record()
        );
    }

    #[test]
    fn missing_duplicate_stale_foreign_and_extra_successor_bytes_refuse() {
        for entry in record()["files"].as_array().unwrap() {
            let path = entry["path"].as_str().unwrap();
            let after = entry["after"]["wholeUtf8"].as_str().unwrap();
            let before = entry["before"]["wholeUtf8"].as_str().unwrap();
            let needle = entry["hunks"][0]["after"].as_str().unwrap();
            for changed in [
                after.replacen(needle, "", 1),
                format!("{after}{needle}"),
                before.to_owned(),
                "foreign source".to_owned(),
                format!("{after}\n"),
            ] {
                assert!(std::panic::catch_unwind(|| restore(path, &changed, entry)).is_err());
                assert_eq!(source_before(path, changed.clone()), changed);
            }
            assert!(std::panic::catch_unwind(|| restore("foreign/path.rs", after, entry)).is_err());
        }
    }

    #[test]
    fn physical_admission_refuses_changed_missing_moved_and_symlinked_owners() {
        let root = tempfile::tempdir().unwrap();
        for entry in record()["files"].as_array().unwrap() {
            let path = root.path().join(entry["path"].as_str().unwrap());
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, entry["after"]["wholeUtf8"].as_str().unwrap()).unwrap();
        }
        authenticate_physical_in(root.path());
        for entry in record()["files"].as_array().unwrap() {
            let path = root.path().join(entry["path"].as_str().unwrap());
            let after = entry["after"]["wholeUtf8"].as_str().unwrap();
            let before = entry["before"]["wholeUtf8"].as_str().unwrap();
            let needle = entry["hunks"][0]["after"].as_str().unwrap();
            for changed in [
                after.replacen(needle, "", 1),
                format!("{after}{needle}"),
                before.to_owned(),
                "foreign source".to_owned(),
                format!("{after}\n"),
            ] {
                fs::write(&path, changed).unwrap();
                assert!(
                    std::panic::catch_unwind(|| authenticate_physical_in(root.path())).is_err()
                );
            }
            fs::remove_file(&path).unwrap();
            assert!(std::panic::catch_unwind(|| authenticate_physical_in(root.path())).is_err());
            let moved = path.with_extension("rs.moved");
            fs::write(&moved, after).unwrap();
            assert!(std::panic::catch_unwind(|| authenticate_physical_in(root.path())).is_err());
            fs::rename(&moved, &path).unwrap();
            #[cfg(unix)]
            {
                fs::rename(&path, &moved).unwrap();
                std::os::unix::fs::symlink(&moved, &path).unwrap();
                assert!(
                    std::panic::catch_unwind(|| authenticate_physical_in(root.path())).is_err()
                );
                fs::remove_file(&path).unwrap();
                fs::rename(&moved, &path).unwrap();
            }
            authenticate_physical_in(root.path());
        }
    }
}
