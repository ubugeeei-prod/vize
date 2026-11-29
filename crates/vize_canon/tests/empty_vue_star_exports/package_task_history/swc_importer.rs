//! The exact SWC importer insertion, before every original provider qualification.
use crate::support;
use serde_json::{Value, json};
use std::fs;

const LOCK: &str = "pnpm-lock.yaml";
const MANIFEST: &str = "npm/builder/swc/package.json";
const CURRENT_BYTES: usize = 1_106_919;
const CURRENT_SHA: &str = "5dda7676e2ddcf48cd24f911b9ba5ff8119bc8c4c0d9e24698dc8e3bec9ade35";
const PREVIOUS_BYTES: usize = 1_105_666;
const PREVIOUS_SHA: &str = "29aa18559252209419271c9b24891fb910eb340294506e9e18767ac1df117384";
const MANIFEST_BYTES: usize = 1_841;
const MANIFEST_SHA: &str = "3253796354fcd8ecbe7c17a4ec4fea50ca6cdacddfd1d0fc4d7e45dc4d330cea";
const ADDED: &str = r#"  npm/builder/swc:
    dependencies:
      '@vizejs/native':
        specifier: workspace:*
        version: link:../../native
      diff:
        specifier: 9.0.0
        version: 9.0.0
      oxc-parser:
        specifier: catalog:oxc
        version: 0.157.0
      webpack-sources:
        specifier: 3.7.0
        version: 3.7.0
    devDependencies:
      '@jridgewell/trace-mapping':
        specifier: 0.3.31
        version: 0.3.31
      '@swc/core':
        specifier: 1.16.22
        version: 1.16.22(@swc/helpers@0.5.24)
      '@types/node':
        specifier: catalog:typescript
        version: 25.9.2
      '@vizejs/builder-shared':
        specifier: workspace:*
        version: link:../shared
      typescript:
        specifier: catalog:typescript
        version: 6.0.3
      vite-plus:
        specifier: catalog:vite-stack
        version: 0.1.24(@types/node@25.9.2)(@voidzero-dev/vite-plus-core@0.1.24(@types/node@25.9.2)(esbuild@0.28.1)(jiti@2.7.0)(sass@1.108.1)(terser@5.51.2)(tsx@4.23.15)(typescript@6.0.3)(yaml@2.9.1))(esbuild@0.28.1)(happy-dom@21.0.4)(jiti@2.7.0)(sass@1.108.1)(terser@5.51.2)(tsx@4.23.15)(typescript@6.0.3)(yaml@2.9.1)
      vue:
        specifier: catalog:vue-stable
        version: 3.5.35(typescript@6.0.3)

"#;

/// Refuse any byte change outside this one authored importer insertion.
pub(crate) fn before_swc_importer(path: &str, body: &[u8]) -> Option<Vec<u8>> {
    if path != LOCK || body.len() != CURRENT_BYTES || support::hash(body) != CURRENT_SHA {
        return None;
    }
    let current = std::str::from_utf8(body).ok()?;
    if current.matches(ADDED).count() != 1 {
        return None;
    }
    let previous = current.replacen(ADDED, "", 1).into_bytes();
    (previous.len() == PREVIOUS_BYTES && support::hash(&previous) == PREVIOUS_SHA)
        .then_some(previous)
}

#[cfg(test)]
pub(crate) fn current_lock_before_swc_importer() -> Vec<u8> {
    let current = fs::read(support::repository().join(LOCK)).unwrap();
    before_swc_importer(LOCK, &current).unwrap_or(current)
}

pub(crate) fn swc_qualification_successor(
    predecessor: &Value,
    previous_lock: &[u8],
    lock: &[u8],
) -> Result<Value, &'static str> {
    let manifest = fs::read(support::repository().join(MANIFEST))
        .map_err(|_| "complete SWC importer manifest")?;
    successor(predecessor, previous_lock, lock, &manifest)
}

fn successor(
    predecessor: &Value,
    previous_lock: &[u8],
    lock: &[u8],
    manifest: &[u8],
) -> Result<Value, &'static str> {
    if predecessor["finalQualificationLock"]["path"] != LOCK
        || predecessor["finalQualificationLock"]["bytes"] != PREVIOUS_BYTES
        || predecessor["finalQualificationLock"]["sha256"] != PREVIOUS_SHA
        || previous_lock.len() != PREVIOUS_BYTES
        || support::hash(previous_lock) != PREVIOUS_SHA
        || before_swc_importer(LOCK, lock).as_deref() != Some(previous_lock)
        || manifest.len() != MANIFEST_BYTES
        || support::hash(manifest) != MANIFEST_SHA
    {
        return Err("exact SWC manifest/importer and whole qualification predecessor");
    }
    Ok(json!({
        "version": 1,
        "kind": "exact-provider-qualification-swc-importer-successor",
        "nativeAcceptanceCredit": false,
        "previousQualificationLock": predecessor["finalQualificationLock"],
        "finalQualificationLock": { "path": LOCK, "bytes": lock.len(), "sha256": support::hash(lock) },
        "finalQualificationPackage": predecessor["finalQualificationPackage"],
        "workspaceManifest": predecessor["workspaceManifest"],
        "importer": "npm/builder/swc",
        "manifest": { "path": MANIFEST, "bytes": manifest.len(), "sha256": support::hash(manifest) },
        "scope": "Only the exact SWC importer insertion; every pre-existing lock byte and every provider/native membership comparison remains unchanged.",
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_importer_reconstructs_the_whole_predecessor_and_original_history() {
        let current = fs::read_to_string(support::repository().join(LOCK)).unwrap();
        let previous = before_swc_importer(LOCK, current.as_bytes()).unwrap();
        assert_eq!(ADDED.len(), 1_253);
        assert_eq!(current.len() - previous.len(), ADDED.len());
        assert_eq!(support::hash(&previous), PREVIOUS_SHA);
        let previous_text = String::from_utf8(previous.clone()).unwrap();
        let boundary = "  npm/builder/turbopack:\n";
        assert_eq!(previous_text.matches(boundary).count(), 1);
        assert_eq!(
            previous_text.replacen(boundary, &format!("{ADDED}{boundary}"), 1),
            current
        );
        assert!(before_swc_importer(LOCK, &previous).is_none());
        assert!(super::super::before_parser_free_builders(LOCK, &previous).is_some());
        assert_eq!(
            super::super::restore(LOCK, current.clone()),
            super::super::restore(LOCK, previous_text)
        );
        assert_eq!(
            super::super::before_translation_worker(LOCK, current.as_bytes()),
            super::super::before_translation_worker(LOCK, &previous)
        );
    }

    #[test]
    fn missing_duplicate_renamed_and_unrelated_lock_bytes_cannot_use_the_successor() {
        let current = fs::read_to_string(support::repository().join(LOCK)).unwrap();
        assert!(before_swc_importer("foreign-lock.yaml", current.as_bytes()).is_none());
        for changed in [
            current.replacen(ADDED, "", 1),
            current.replacen(ADDED, &format!("{ADDED}{ADDED}"), 1),
            current.replacen("  npm/builder/swc:\n", "  npm/builder/other:\n", 1),
            current.replacen("pythonia@1.2.6", "pythonia@0.0.0", 1),
            format!("{current}\n"),
        ] {
            assert_ne!(changed, current);
            assert!(before_swc_importer(LOCK, changed.as_bytes()).is_none());
        }
    }

    #[test]
    fn the_successor_refuses_changed_manifest_predecessor_and_foreign_lock() {
        let lock = fs::read(support::repository().join(LOCK)).unwrap();
        let previous = before_swc_importer(LOCK, &lock).unwrap();
        let manifest = fs::read(support::repository().join(MANIFEST)).unwrap();
        let predecessor = json!({"finalQualificationLock": {"path": LOCK, "bytes": previous.len(), "sha256": support::hash(&previous)}});
        assert_eq!(
            successor(&predecessor, &previous, &lock, &manifest).unwrap()["nativeAcceptanceCredit"],
            false
        );
        let mut changed = manifest.clone();
        changed.push(b'\n');
        assert!(successor(&predecessor, &previous, &lock, &changed).is_err());
        assert!(
            successor(
                &predecessor,
                &previous[..previous.len() - 1],
                &lock,
                &manifest
            )
            .is_err()
        );
        let mut changed = lock.clone();
        changed.push(b'\n');
        assert!(successor(&predecessor, &previous, &changed, &manifest).is_err());
        let mut foreign = predecessor.clone();
        foreign["finalQualificationLock"]["path"] = json!("foreign-lock.yaml");
        assert!(successor(&foreign, &previous, &lock, &manifest).is_err());
    }
}
