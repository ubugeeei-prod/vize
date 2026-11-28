//! Exact additive npm runtime importer; all existing resolutions stay authenticated.
use crate::support;
use serde_json::{Value, json};

const LOCK: &str = "pnpm-lock.yaml";
const CURRENT_BYTES: usize = 1_107_708;
const CURRENT_SHA: &str = "96ed37d91555d724c26aebb66791362be6f28734b8894f871b92dc8609a14cc1";
const PREVIOUS_BYTES: usize = 1_106_642;
const PREVIOUS_SHA: &str = "d0e5fcd90b618bbb289f2ab8eb9d461dda893fce81a4b9647773332861a6a998";
const START: &str = "  npm/native-runtime:\n";
const END: &str = "  npm/plugin-sdk:\n";

pub(crate) fn before_native_runtime_importer(path: &str, body: &[u8]) -> Option<Vec<u8>> {
    if path != LOCK || body.len() != CURRENT_BYTES || support::hash(body) != CURRENT_SHA {
        return None;
    }
    let text = std::str::from_utf8(body).ok()?;
    if text.matches(START).count() != 1 {
        return None;
    }
    let start = text.find(START)?;
    let end = start + text.get(start..)?.find(END)?;
    let importer = body.get(start..end)?;
    if importer.len() != 1_066
        || support::hash(importer)
            != "3412933e0d4ca2d43464cc9053f3d88d4ea102a947f52efb6053cd7c587f3d0f"
    {
        return None;
    }
    let previous = [&body[..start], &body[end..]].concat();
    (previous.len() == PREVIOUS_BYTES && support::hash(&previous) == PREVIOUS_SHA)
        .then_some(previous)
}

pub(crate) fn native_runtime_qualification_successor(
    predecessor: &Value,
    previous_lock: &[u8],
    lock: &[u8],
) -> Result<Value, &'static str> {
    if predecessor["finalQualificationLock"]
        != json!({ "path": LOCK, "bytes": previous_lock.len(), "sha256": support::hash(previous_lock) })
        || before_native_runtime_importer(LOCK, lock).as_deref() != Some(previous_lock)
    {
        return Err("exact native runtime importer qualification predecessor");
    }
    Ok(json!({
        "version": 1,
        "kind": "exact-provider-qualification-native-runtime-importer-successor",
        "nativeAcceptanceCredit": false,
        "previousQualificationLock": predecessor["finalQualificationLock"],
        "finalQualificationLock": { "path": LOCK, "bytes": lock.len(), "sha256": support::hash(lock) },
        "finalQualificationPackage": predecessor["finalQualificationPackage"],
        "workspaceManifest": predecessor["workspaceManifest"],
        "importer": "npm/native-runtime",
        "scope": "additive experimental npm runtime importer; existing resolutions unchanged",
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn runtime_inverse_retains_the_exact_development_fixture_and_earlier_history() {
        let current = std::fs::read(support::repository().join(LOCK)).unwrap();
        let previous = before_native_runtime_importer(LOCK, &current).unwrap();
        assert_eq!(support::hash(&previous), PREVIOUS_SHA);
        assert!(super::super::before_native_host_importer(LOCK, &previous).is_some());
        for changed in [
            current.iter().copied().chain([b'\n']).collect::<Vec<_>>(),
            String::from_utf8(current.clone())
                .unwrap()
                .replace("  npm/native-runtime:\n", "  npm/foreign-runtime:\n")
                .into_bytes(),
            String::from_utf8(current.clone())
                .unwrap()
                .replace("pythonia@1.2.6", "pythonia@0.0.0")
                .into_bytes(),
        ] {
            assert_ne!(changed, current);
            assert!(before_native_runtime_importer(LOCK, &changed).is_none());
        }
        assert!(before_native_runtime_importer("foreign-lock.yaml", &current).is_none());
        assert!(before_native_runtime_importer(LOCK, &previous).is_none());
    }
}
