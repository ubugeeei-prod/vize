//! Authenticate the #13689 source successor before the unchanged history.
use super::support;
use serde_json::{Value, json};
use std::{fs, sync::OnceLock};

const RECORD_SHA: &str = "1ddef17b8bda2365094b945b14cb9a9257f8b734894f21b87c5b2d0341723e22";
const PATHS: [&str; 9] = [
    "npm/cli/virtual-ts.d.ts",
    "npm/cli/virtual-ts.d.mts",
    "npm/cli/virtual-ts.d.cts",
    "crates/vize_canon/src/virtual_ts/helpers/declarations/component-checks.d.ts.txt",
    "crates/vize_canon/src/virtual_ts/helpers/shared_types.rs",
    "crates/vize_canon/src/virtual_ts/scope/component_prop_checker/check_helpers.rs",
    "crates/vize_canon/src/virtual_ts/expressions/constructor_instance.rs",
    "crates/vize_canon/src/virtual_ts/generator/component_export.rs",
    "crates/vize_canon/src/batch/executor/declaration_outputs/fields.rs",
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
            "/../../tests/_fixtures/tooling/component-intersection-props-13689-source.json"
        ));
        assert_eq!(support::hash(bytes), RECORD_SHA);
        let record: Value = serde_json::from_slice(bytes).unwrap();
        assert_eq!(record["schema"], "vize.componentIntersectionPropsSource.v1");
        assert_eq!(record["issue"], 13689);
        assert_eq!(record["pullRequest"], 13912);
        assert_eq!(
            record["beforeSourceRevision"],
            "7c868fc07770f0e552375c4d348e09103a5a2150"
        );
        assert_eq!(
            record["sourceRevision"],
            "7e06698e13722c1550ef7202d494fa3331c586f3"
        );
        assert_eq!(
            record["credit"],
            json!({ "compiled": false, "native": false, "performance": false })
        );
        assert_eq!(record["logicalPreambleRole"], "exact-source-composition-prediction-checked-against-both-compiled-constants-by-native-tests");
        let files = record["files"].as_array().unwrap();
        assert_eq!(files.len(), PATHS.len());
        for (entry, path) in files.iter().zip(PATHS) {
            assert_eq!(entry["path"], path);
        }
        assert_eq!(record["preambleSourceCone"].as_array().unwrap().len(), 22);
        assert_eq!(record["compiledPreamble"]["path"], "vize_canon::virtual_ts::SHARED_PREAMBLE_DTS");
        assert_eq!(record["compiledStrictPreamble"]["path"], "vize_canon::virtual_ts::SHARED_PREAMBLE_STRICT_DTS");
        for entry in files.iter().chain(PREAMBLES.map(|key| &record[key])) {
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

/// Only an exact successor enters this inverse. Older images remain subject
/// to the unchanged authentication in the subsequent historical layers.
pub(super) fn source_before(path: &str, current: String) -> String {
    let current = super::inline_component_helper_hygiene::source_before(path, current);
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

pub(super) fn preamble_before(current: &str) -> String {
    match PREAMBLES
        .map(|key| &record()[key])
        .into_iter()
        .find(|entry| is_after(current, entry))
    {
        Some(entry) => restore(entry["path"].as_str().unwrap(), current, entry),
        None => current.to_owned(),
    }
}

fn authenticate_physical() {
    // Authenticate the actual successor first, then retain the unchanged
    // #13689 identity checks on its exact normalized predecessor image.
    super::inline_component_helper_hygiene::authenticate_physical();
    let record = record();
    for entry in record["files"].as_array().unwrap() {
        let relative = entry["path"].as_str().unwrap();
        let path = support::repository().join(support::relative(relative));
        assert!(fs::symlink_metadata(&path).unwrap().is_file());
        let current = fs::read_to_string(path).unwrap();
        let previous = super::inline_component_helper_hygiene::source_before(relative, current);
        authenticate(&previous, &entry["after"]);
    }
    for source in record["preambleSourceCone"].as_array().unwrap() {
        let path = support::relative(source["path"].as_str().unwrap());
        let path = support::repository().join(path);
        assert!(fs::symlink_metadata(&path).unwrap().is_file());
        authenticate(&fs::read_to_string(path).unwrap(), &source["after"]);
    }
    authenticate(
        vize_canon::virtual_ts::SHARED_PREAMBLE_DTS,
        &record["compiledPreamble"]["after"],
    );
    authenticate(
        vize_canon::virtual_ts::SHARED_PREAMBLE_STRICT_DTS,
        &record["compiledStrictPreamble"]["after"],
    );
}

pub(super) fn retain_provenance(manifest: &mut Value) {
    authenticate_physical();
    manifest["provenance"]["currentComponentIntersectionPropsUpdate"] = record().clone();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn actual_sources_and_both_compiled_preambles_restore_the_pinned_predecessor() {
        authenticate_physical();
        let record = record();
        for entry in record["files"].as_array().unwrap() {
            let path = entry["path"].as_str().unwrap();
            let actual = fs::read_to_string(support::repository().join(path)).unwrap();
            assert_eq!(source_before(path, actual), entry["before"]["wholeUtf8"]);
        }
        for (actual, key) in [
            (
                vize_canon::virtual_ts::SHARED_PREAMBLE_DTS,
                "compiledPreamble",
            ),
            (
                vize_canon::virtual_ts::SHARED_PREAMBLE_STRICT_DTS,
                "compiledStrictPreamble",
            ),
        ] {
            assert_eq!(preamble_before(actual), record[key]["before"]["wholeUtf8"]);
        }
    }

    #[test]
    fn complete_round_trips_retain_every_byte_and_leave_older_images_unchanged() {
        let record = record();
        for entry in record["files"]
            .as_array()
            .unwrap()
            .iter()
            .chain(PREAMBLES.map(|key| &record[key]))
        {
            let path = entry["path"].as_str().unwrap();
            let after = entry["after"]["wholeUtf8"].as_str().unwrap();
            let before = restore(path, after, entry);
            let mut round_trip = before.clone();
            for hunk in entry["hunks"].as_array().unwrap().iter().rev() {
                let old = hunk["before"].as_str().unwrap();
                assert_eq!(round_trip.matches(old).count(), 1);
                round_trip = round_trip.replacen(old, hunk["after"].as_str().unwrap(), 1);
            }
            assert_eq!(round_trip, after);
            assert_eq!(source_before(path, before.clone()), before);
            assert_eq!(preamble_before(&before), before);
        }
        assert_eq!(source_before("other.rs", "same".to_owned()), "same");
        let mut manifest = json!({ "provenance": { "existing": "unchanged" } });
        retain_provenance(&mut manifest);
        assert_eq!(manifest["provenance"]["existing"], "unchanged");
    }

    #[test]
    fn missing_duplicate_stale_foreign_and_extra_successor_bytes_refuse() {
        let record = record();
        for entry in record["files"]
            .as_array()
            .unwrap()
            .iter()
            .chain(PREAMBLES.map(|key| &record[key]))
        {
            let path = entry["path"].as_str().unwrap();
            let after = entry["after"]["wholeUtf8"].as_str().unwrap();
            let before = entry["before"]["wholeUtf8"].as_str().unwrap();
            let hunk = &entry["hunks"][0];
            let needle = hunk["after"].as_str().unwrap();
            for changed in [
                after.replacen(needle, "", 1),
                format!("{after}{needle}"),
                before.to_owned(),
                "foreign source".to_owned(),
                format!("{after}\n"),
            ] {
                assert!(std::panic::catch_unwind(|| restore(path, &changed, entry)).is_err());
            }
            assert!(std::panic::catch_unwind(|| restore("foreign/path.rs", after, entry)).is_err());
        }
    }
}
