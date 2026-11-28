//! An exact private fixture importer; the complete qualified lock stays authenticated.
use crate::support;
use serde_json::{Value, json};

const LOCK: &str = "pnpm-lock.yaml";
const CURRENT_BYTES: usize = 1_106_544;
const CURRENT_SHA: &str = "55e5c2bb983025b75b370ae9c46551fccbd25df1a66c238a494be62cf72b2eb4";
const PREVIOUS_BYTES: usize = 1_105_666;
const PREVIOUS_SHA: &str = "29aa18559252209419271c9b24891fb910eb340294506e9e18767ac1df117384";
const IMPORTER: &str = r#"  npm/native-host-fixture:
    dependencies:
      '@vizejs/marquette':
        specifier: workspace:*
        version: link:../marquette
      vue:
        specifier: catalog:vue-production
        version: 3.5.42(typescript@6.0.3)
    devDependencies:
      '@types/node':
        specifier: catalog:typescript
        version: 25.9.2
      '@vizejs/native':
        specifier: workspace:*
        version: link:../native
      typescript:
        specifier: catalog:typescript
        version: 6.0.3
      vite-plus:
        specifier: catalog:vite-stack
        version: 0.1.24(@types/node@25.9.2)(@voidzero-dev/vite-plus-core@0.1.24(@types/node@25.9.2)(esbuild@0.28.1)(jiti@2.7.0)(sass@1.108.1)(terser@5.51.2)(tsx@4.23.15)(typescript@6.0.3)(yaml@2.9.1))(esbuild@0.28.1)(happy-dom@21.0.4)(jiti@2.7.0)(sass@1.108.1)(terser@5.51.2)(tsx@4.23.15)(typescript@6.0.3)(yaml@2.9.1)

"#;

pub(crate) fn before_native_host_importer(path: &str, body: &[u8]) -> Option<Vec<u8>> {
    if path != LOCK || body.len() != CURRENT_BYTES || support::hash(body) != CURRENT_SHA {
        return None;
    }
    let current = std::str::from_utf8(body).ok()?;
    if current.matches(IMPORTER).count() != 1 {
        return None;
    }
    let previous = current.replacen(IMPORTER, "", 1).into_bytes();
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
    before_native_host_importer(LOCK, &current).unwrap_or(current)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_importer_inverse_preserves_the_whole_lock_and_existing_history() {
        let current = std::fs::read_to_string(support::repository().join(LOCK)).unwrap();
        let previous = before_native_host_importer(LOCK, current.as_bytes()).unwrap();
        assert_eq!(IMPORTER.len(), 878);
        assert_eq!(current.len() - previous.len(), IMPORTER.len());
        assert_eq!(support::hash(&previous), PREVIOUS_SHA);
        assert!(super::super::before_parser_free_builders(LOCK, &previous).is_some());
        let previous = String::from_utf8(previous).unwrap();
        assert_eq!(previous.matches("  npm/native-host-fixture:\n").count(), 0);
        assert_eq!(
            previous.replacen(
                "  npm/plugin-sdk:\n",
                &format!("{IMPORTER}  npm/plugin-sdk:\n"),
                1
            ),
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
        let current = std::fs::read_to_string(support::repository().join(LOCK)).unwrap();
        assert!(before_native_host_importer("foreign-lock.yaml", current.as_bytes()).is_none());
        for changed in [
            current.replacen(IMPORTER, "", 1),
            current.replacen(IMPORTER, &format!("{IMPORTER}{IMPORTER}"), 1),
            current.replacen(
                IMPORTER,
                &IMPORTER.replace("link:../marquette", "link:../native"),
                1,
            ),
            current.replacen(
                "  npm/native-host-fixture:\n",
                "  npm/foreign-host-fixture:\n",
                1,
            ),
            current.replacen("pythonia@1.2.6", "pythonia@0.0.0", 1),
            format!("{current}\n"),
        ] {
            assert_ne!(changed, current);
            assert!(before_native_host_importer(LOCK, changed.as_bytes()).is_none());
        }
    }
}
