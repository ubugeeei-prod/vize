//! An exact private fixture importer; the complete qualified lock stays authenticated.
use crate::support;
use serde_json::{Value, json};

const LOCK: &str = "pnpm-lock.yaml";
const CURRENT_BYTES: usize = 1_106_642;
const CURRENT_SHA: &str = "d0e5fcd90b618bbb289f2ab8eb9d461dda893fce81a4b9647773332861a6a998";
const IMPORTER_BYTES: usize = 976;
const IMPORTER_SHA: &str = "27abd2db386bca2e34ca0c9d34ce8d79b1317510bb56428a86862a9d0d21c380";
const PREVIOUS_BYTES: usize = 1_105_666;
const PREVIOUS_SHA: &str = "29aa18559252209419271c9b24891fb910eb340294506e9e18767ac1df117384";
const START: &str = "  npm/native-host-fixture:\n";
const END: &str = "  npm/plugin-sdk:\n";

pub(crate) fn before_native_host_importer(path: &str, body: &[u8]) -> Option<Vec<u8>> {
    if path != LOCK || body.len() != CURRENT_BYTES || support::hash(body) != CURRENT_SHA {
        return None;
    }
    let current = std::str::from_utf8(body).ok()?;
    if current.matches(START).count() != 1 {
        return None;
    }
    let start = current.find(START)?;
    let end = start + current.get(start..)?.find(END)?;
    let importer = body.get(start..end)?;
    if importer.len() != IMPORTER_BYTES || support::hash(importer) != IMPORTER_SHA {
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
    let current = super::historical_lock_before_audit_dependencies();
    before_native_host_importer(LOCK, &current).unwrap_or(current)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn current_lock() -> String {
        String::from_utf8(super::super::historical_lock_before_audit_dependencies()).unwrap()
    }

    fn importer(current: &str) -> &str {
        let start = current.find(START).unwrap();
        let end = start + current[start..].find(END).unwrap();
        &current[start..end]
    }

    #[test]
    fn exact_importer_inverse_preserves_the_whole_lock_and_existing_history() {
        let current = current_lock();
        let previous = before_native_host_importer(LOCK, current.as_bytes()).unwrap();
        let importer = importer(&current);
        assert_eq!(importer.len(), IMPORTER_BYTES);
        assert_eq!(current.len() - previous.len(), importer.len());
        assert_eq!(support::hash(&previous), PREVIOUS_SHA);
        assert!(super::super::before_parser_free_builders(LOCK, &previous).is_some());
        let previous = String::from_utf8(previous).unwrap();
        assert_eq!(previous.matches(START).count(), 0);
        assert_eq!(
            previous.replacen(END, &format!("{importer}{END}"), 1),
            current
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

    #[test]
    fn missing_duplicate_foreign_and_changed_lock_bytes_cannot_use_the_importer_edge() {
        let current = current_lock();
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
            current.replacen(
                importer,
                &importer.replace("link:../builder/vite", "link:../builder/unplugin"),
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
