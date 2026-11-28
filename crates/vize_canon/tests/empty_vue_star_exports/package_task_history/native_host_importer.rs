//! An exact private fixture importer; the complete qualified lock stays authenticated.
use crate::support;
use serde_json::{Value, json};

const LOCK: &str = "pnpm-lock.yaml";
// Whole locks and exact importer blocks for the offline and development fixtures.
const ADMISSIONS: [(usize, &str, usize, &str); 2] = [
    (
        1_106_544,
        "55e5c2bb983025b75b370ae9c46551fccbd25df1a66c238a494be62cf72b2eb4",
        878,
        "10d4f6f83472b67694e381ddb4df2a67520a9aa141c245c8666964e2f07b7d36",
    ),
    (
        1_106_642,
        "d0e5fcd90b618bbb289f2ab8eb9d461dda893fce81a4b9647773332861a6a998",
        976,
        "27abd2db386bca2e34ca0c9d34ce8d79b1317510bb56428a86862a9d0d21c380",
    ),
];
const PREVIOUS_BYTES: usize = 1_105_666;
const PREVIOUS_SHA: &str = "29aa18559252209419271c9b24891fb910eb340294506e9e18767ac1df117384";
const START: &str = "  npm/native-host-fixture:\n";
const END: &str = "  npm/plugin-sdk:\n";
#[cfg(test)]
const DEVELOPMENT_ADDITION: &str = "      '@vizejs/vite-plugin':\n        specifier: workspace:*\n        version: link:../builder/vite\n";

pub(crate) fn before_native_host_importer(path: &str, body: &[u8]) -> Option<Vec<u8>> {
    if path != LOCK {
        return None;
    }
    let hash = support::hash(body);
    let admission = ADMISSIONS
        .iter()
        .find(|(bytes, sha, _, _)| body.len() == *bytes && hash == *sha)?;
    let current = std::str::from_utf8(body).ok()?;
    if current.matches(START).count() != 1 {
        return None;
    }
    let start = current.find(START)?;
    let end = start + current.get(start..)?.find(END)?;
    let importer = body.get(start..end)?;
    if importer.len() != admission.2 || support::hash(importer) != admission.3 {
        return None;
    }
    let previous = [&body[..start], &body[end..]].concat();
    (previous.len() == PREVIOUS_BYTES && support::hash(&previous) == PREVIOUS_SHA)
        .then_some(previous)
}

pub(crate) fn native_host_qualification_successor(
    predecessor: &Value,
    previous_lock: &[u8],
    lock: &[u8],
) -> Result<Value, &'static str> {
    if predecessor["finalQualificationLock"]
        != json!({ "path": LOCK, "bytes": previous_lock.len(), "sha256": support::hash(previous_lock) })
        || before_native_host_importer(LOCK, lock).as_deref() != Some(previous_lock)
    {
        return Err("exact native host importer qualification predecessor");
    }
    Ok(json!({
        "version": 1,
        "kind": "exact-provider-qualification-native-host-importer-successor",
        "nativeAcceptanceCredit": false,
        "previousQualificationLock": predecessor["finalQualificationLock"],
        "finalQualificationLock": { "path": LOCK, "bytes": lock.len(), "sha256": support::hash(lock) },
        "finalQualificationPackage": predecessor["finalQualificationPackage"],
        "workspaceManifest": predecessor["workspaceManifest"],
        "importer": "npm/native-host-fixture",
        "scope": "private fixture importer only; existing package resolutions remain unchanged",
    }))
}

#[cfg(test)]
pub(crate) fn current_lock_before_native_host_importer() -> Vec<u8> {
    let current = std::fs::read(support::repository().join(LOCK)).unwrap();
    let current = super::before_native_runtime_importer(LOCK, &current).unwrap_or(current);
    before_native_host_importer(LOCK, &current).unwrap_or(current)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn admitted_locks() -> [String; 2] {
        let current = std::fs::read_to_string(support::repository().join(LOCK)).unwrap();
        let current = super::super::before_native_runtime_importer(LOCK, current.as_bytes())
            .map(|bytes| String::from_utf8(bytes).unwrap())
            .unwrap_or(current);
        assert_eq!(support::hash(current.as_bytes()), ADMISSIONS[1].1);
        let offline = current.replacen(DEVELOPMENT_ADDITION, "", 1);
        assert_eq!(support::hash(offline.as_bytes()), ADMISSIONS[0].1);
        [offline, current]
    }

    fn importer(current: &str) -> &str {
        let start = current.find(START).unwrap();
        let end = start + current[start..].find(END).unwrap();
        &current[start..end]
    }

    #[test]
    fn both_exact_importer_inverses_preserve_the_whole_lock_and_existing_history() {
        for (current, admission) in admitted_locks().iter().zip(ADMISSIONS) {
            let previous = before_native_host_importer(LOCK, current.as_bytes()).unwrap();
            let importer = importer(current);
            assert_eq!(importer.len(), admission.2);
            assert_eq!(current.len() - previous.len(), importer.len());
            assert_eq!(support::hash(&previous), PREVIOUS_SHA);
            assert!(super::super::before_parser_free_builders(LOCK, &previous).is_some());
            let previous = String::from_utf8(previous).unwrap();
            assert_eq!(previous.matches(START).count(), 0);
            assert_eq!(
                previous.replacen(END, &format!("{importer}{END}"), 1),
                *current
            );
            assert!(before_native_host_importer(LOCK, previous.as_bytes()).is_none());
            assert_eq!(
                super::super::restore(LOCK, current.clone()),
                super::super::restore(LOCK, previous.clone())
            );
            assert_eq!(
                super::super::before_translation_worker(LOCK, current.as_bytes()),
                super::super::before_translation_worker(LOCK, previous.as_bytes())
            );
            assert!(super::super::before_translation_worker(LOCK, current.as_bytes()).is_some());
        }
    }

    #[test]
    fn missing_duplicate_foreign_and_changed_lock_bytes_cannot_use_the_importer_edge() {
        for current in admitted_locks() {
            let importer = importer(&current);
            assert!(before_native_host_importer("foreign-lock.yaml", current.as_bytes()).is_none());
            for changed in [
                current.replacen(importer, "", 1),
                current.replacen(importer, &format!("{importer}{importer}"), 1),
                current.replacen(
                    importer,
                    &importer.replace("link:../marquette", "link:../native"),
                    1,
                ),
                current.replacen(START, "  npm/foreign-host-fixture:\n", 1),
                current.replacen("pythonia@1.2.6", "pythonia@0.0.0", 1),
                format!("{current}\n"),
            ] {
                assert_ne!(changed, current);
                assert!(before_native_host_importer(LOCK, changed.as_bytes()).is_none());
            }
        }
    }

    #[test]
    fn a_different_development_dependency_is_not_an_admitted_successor() {
        let current = admitted_locks()[1].clone();
        let changed = current.replacen(
            DEVELOPMENT_ADDITION,
            &DEVELOPMENT_ADDITION.replace("link:../builder/vite", "link:../builder/unplugin"),
            1,
        );
        assert_ne!(changed, current);
        assert!(before_native_host_importer(LOCK, changed.as_bytes()).is_none());
    }
}
