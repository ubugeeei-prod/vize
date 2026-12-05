//! Overlay membership and failed probes remain part of a graph's read set.
use super::ContextFingerprint;
use std::path::{Path, PathBuf};
use vize_carton::{FxHashMap, cstr};

fn captured(root: &Path, overlays: &FxHashMap<PathBuf, &str>) -> ContextFingerprint {
    let mut fingerprint = ContextFingerprint::capture(
        &root.join("Host.vue"),
        "host",
        overlays,
        Default::default(),
        &Default::default(),
        None,
        None,
    );
    let mut paths = ["Host.vue", "Dependency.vue", "Missing.vue"].map(|name| root.join(name));
    paths.sort();
    fingerprint.stamps = paths
        .iter()
        .map(|path| crate::package_route::stamp::InputStamp::capture(path.clone()))
        .collect();
    fingerprint
}

fn overlays<'a>(
    root: &Path,
    dependency: Option<&'a str>,
    missing: Option<&'a str>,
) -> FxHashMap<PathBuf, &'a str> {
    [("Dependency.vue", dependency), ("Missing.vue", missing)]
        .into_iter()
        .filter_map(|(name, source)| source.map(|text| (root.join(name), text)))
        .collect()
}

#[test]
fn dependency_open_edit_close_and_new_failed_probe_follow_exact_buffer_bytes() {
    let directory = tempfile::tempdir().unwrap();
    let root = vize_carton::path::canonicalize_non_verbatim(directory.path());
    std::fs::write(root.join("Dependency.vue"), "disk").unwrap();
    assert!(!root.join("Missing.vue").exists());
    let states = [None, Some("first"), Some("other")];
    for old_dependency in states {
        for next_dependency in states {
            for old_missing in states {
                for next_missing in states {
                    let before = overlays(&root, old_dependency, old_missing);
                    let after = overlays(&root, next_dependency, next_missing);
                    let mut stored = captured(&root, &before);
                    stored.compact_overlay_inputs();
                    let current = captured(&root, &after);
                    let expected = old_dependency == next_dependency && old_missing == next_missing;
                    assert_eq!(current.dependency_overlays_match(&stored), expected);
                    assert_eq!(stored.dependency_overlays_current(&after), expected);
                }
            }
        }
    }
}

#[test]
fn ten_thousand_unrelated_buffers_and_host_edits_do_not_invalidate_dependencies() {
    let directory = tempfile::tempdir().unwrap();
    let root = vize_carton::path::canonicalize_non_verbatim(directory.path());
    let mut before = overlays(&root, Some("dependency"), None);
    before.insert(root.join("Host.vue"), "old host");
    let mut stored = captured(&root, &before);
    stored.compact_overlay_inputs();
    let mut after = overlays(&root, Some("dependency"), None);
    after.insert(root.join("Host.vue"), "new host");
    for index in 0..10_000 {
        after.insert(root.join(cstr!("Other{index}.vue")), "unrelated");
    }
    let current = captured(&root, &after);
    assert!(current.dependency_overlays_match(&stored));
    assert!(stored.dependency_overlays_current(&after));
    after.insert(root.join("Missing.vue"), "new unsaved dependency");
    assert!(!stored.dependency_overlays_current(&after));
    assert!(!captured(&root, &after).dependency_overlays_match(&stored));
}
