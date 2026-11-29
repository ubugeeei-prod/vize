//! Authenticate checked helper reads before the pinned source history.
use super::support;
use serde_json::{Value, json};
use std::{fs, path::Path, sync::OnceLock};

const RECORD_SHA: &str = "cfca61052cc2d119f59f5c0c7193cc59fc1c866f6e09f19487e3fb9c588539f6";
const PREDECESSOR_SHA: &str = "d6730d957b5e34827a6383a5e5383fb989484c45a01a6f5f7520c94ab3c73259";
const PATHS: [&str; 2] = [
    "crates/vize_canon/src/virtual_ts/generated_names.rs",
    "crates/vize_atelier_sfc/src/script/import_usage_check.rs",
];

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
            "/../../tests/_fixtures/tooling/component-helper-checked-reads-13689-source.json"
        ));
        assert_eq!(support::hash(bytes), RECORD_SHA);
        let record: Value = serde_json::from_slice(bytes).unwrap();
        assert_eq!(
            record["schema"],
            "vize.componentHelperCheckedReadsSource.v1"
        );
        assert_eq!(record["issue"], 13689);
        assert_eq!(record["pullRequest"], 13912);
        assert_eq!(
            record["beforeSourceRevision"],
            "40c7a3119dfd53ddfcc83e78ee7369b98db2ef34"
        );
        assert_eq!(
            record["sourceRevision"],
            "ccc41f08651cba9ce9dbda5b5c08d31231e40368"
        );
        assert_eq!(
            record["credit"],
            json!({ "compiled": false, "native": false, "performance": false })
        );
        assert_eq!(
            record["physicalFilesRole"],
            "exact-two-owner-checked-component-helper-reads-successor"
        );
        assert_eq!(
            record["predecessorSourceRecord"],
            json!({
                "path": "tests/_fixtures/tooling/component-self-operand-13689-source.json",
                "sha256": PREDECESSOR_SHA,
                "sourceRevision": "86a29225d8925d71b776c9559f2734a0faeaa89e",
            })
        );
        let predecessor_bytes = include_bytes!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/tooling/component-self-operand-13689-source.json"
        ));
        assert_eq!(support::hash(predecessor_bytes), PREDECESSOR_SHA);
        let predecessor: Value = serde_json::from_slice(predecessor_bytes).unwrap();
        assert_eq!(
            predecessor["sourceRevision"],
            record["predecessorSourceRecord"]["sourceRevision"]
        );
        const ORIGINAL_SHA: &str = "1ddef17b8bda2365094b945b14cb9a9257f8b734894f21b87c5b2d0341723e22";
        const INLINE_SHA: &str = "eb6e17bdef7f08a3c3ccdb1ed9a75a05b7add7ba04de97ec2796113968ebbf8c";
        let original_bytes = include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/tooling/component-intersection-props-13689-source.json"));
        let inline_bytes = include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/tooling/inline-component-helper-hygiene-13689-source.json"));
        assert_eq!(support::hash(original_bytes), ORIGINAL_SHA);
        assert_eq!(support::hash(inline_bytes), INLINE_SHA);
        const SUMMARY_SHA: &str = "c679c9bdd47e7b4984ca5c4d253a2b415d1cc6c8b32367a8bc6e79b6f618953f";
        let summary_bytes = include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/tooling/summary-component-helper-hygiene-13689-source.json"));
        assert_eq!(support::hash(summary_bytes), SUMMARY_SHA);
        let summary: Value = serde_json::from_slice(summary_bytes).unwrap();
        assert_eq!(record["preservedSourceRecords"], json!([
            { "path": "tests/_fixtures/tooling/component-intersection-props-13689-source.json", "sha256": ORIGINAL_SHA },
            { "path": "tests/_fixtures/tooling/inline-component-helper-hygiene-13689-source.json", "sha256": INLINE_SHA },
            { "path": "tests/_fixtures/tooling/summary-component-helper-hygiene-13689-source.json", "sha256": SUMMARY_SHA },
                { "path": "tests/_fixtures/tooling/component-self-operand-13689-source.json", "sha256": PREDECESSOR_SHA },
        ]));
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
            let previous = summary["files"]
                .as_array()
                .unwrap()
                .iter()
                .find(|previous| previous["path"] == path)
                .unwrap();
            assert_eq!(entry["before"], previous["after"]);
        }
        assert_eq!(
            record["unchangedCompiledPreambles"],
            predecessor["unchangedCompiledPreambles"]
        );
        assert_eq!(
            record["unchangedCompiledPreambles"]
                .as_array()
                .unwrap()
                .len(),
            2
        );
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

/// Normalize only this exact successor before the unchanged historical inverses.
/// Older images remain subject to their existing historical authentication.
pub(super) fn source_before(path: &str, current: String) -> String {
    let current = super::component_qualification_layout::source_before(path, current);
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
        let path = root.join(support::relative(entry["path"].as_str().unwrap()));
        assert!(fs::symlink_metadata(&path).unwrap().is_file());
        let current = super::component_qualification_layout::source_before(
            entry["path"].as_str().unwrap(),
            fs::read_to_string(path).unwrap(),
        );
        authenticate(&current, &entry["after"]);
    }
}

/// Admit only the actual two physical successor owners, never frozen fallbacks.
pub(super) fn authenticate_physical() {
    super::component_qualification_layout::authenticate_physical();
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
    manifest["provenance"]["currentComponentHelperCheckedReadsUpdate"] = record().clone();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn actual_successor_restores_the_pinned_predecessor_and_round_trips_every_byte() {
        authenticate_physical();
        for entry in record()["files"].as_array().unwrap() {
            let path = entry["path"].as_str().unwrap();
            let actual = super::super::component_qualification_layout::source_before(
                path,
                fs::read_to_string(support::repository().join(path)).unwrap(),
            );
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
            manifest["provenance"]["currentComponentHelperCheckedReadsUpdate"],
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
