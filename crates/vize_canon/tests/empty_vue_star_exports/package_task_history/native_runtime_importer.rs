//! Exact additive npm runtime importer; all existing resolutions stay authenticated.
use crate::support;
use serde_json::{Value, json};

const LOCK: &str = "pnpm-lock.yaml";
// Both complete SDK importer revisions retain the same authenticated predecessor.
const ADMISSIONS: [(usize, &str, usize, &str); 2] = [
    (
        1_107_708,
        "96ed37d91555d724c26aebb66791362be6f28734b8894f871b92dc8609a14cc1",
        1_066,
        "3412933e0d4ca2d43464cc9053f3d88d4ea102a947f52efb6053cd7c587f3d0f",
    ),
    (
        1_107_694,
        "07a0c10bdeea0088d820699569ae730aaf58fb0d12c935bcc3575c735728094f",
        1_052,
        "1d09d60724f75ebe86c840a2115e6f7580c332167a18032766a887fc52f6abb2",
    ),
];
const PREVIOUS_BYTES: usize = 1_106_642;
const PREVIOUS_SHA: &str = "d0e5fcd90b618bbb289f2ab8eb9d461dda893fce81a4b9647773332861a6a998";
const START: &str = "  npm/native-runtime:\n";
const END: &str = "  npm/plugin-sdk:\n";

pub(crate) fn before_native_runtime_importer(path: &str, body: &[u8]) -> Option<Vec<u8>> {
    if path != LOCK {
        return None;
    }
    let hash = support::hash(body);
    let admission = ADMISSIONS
        .iter()
        .find(|(bytes, sha, _, _)| body.len() == *bytes && hash == *sha)?;
    let text = std::str::from_utf8(body).ok()?;
    if text.matches(START).count() != 1 {
        return None;
    }
    let start = text.find(START)?;
    let end = start + text.get(start..)?.find(END)?;
    let importer = body.get(start..end)?;
    if importer.len() != admission.2 || support::hash(importer) != admission.3 {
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
    fn both_exact_runtime_importers_retain_every_existing_pin() {
        let current = std::fs::read_to_string(support::repository().join(LOCK)).unwrap();
        let previous_importer = "  npm/native-runtime:\n    dependencies:\n      '@vizejs/marquette':\n        specifier: workspace:*\n        version: link:../marquette\n    devDependencies:\n      '@types/node':\n        specifier: catalog:typescript\n        version: 25.9.2\n      '@vizejs/native':\n        specifier: workspace:*\n        version: link:../native\n      '@vizejs/vite-plugin':\n        specifier: workspace:*\n        version: link:../builder/vite\n      typescript:\n        specifier: catalog:typescript\n        version: 6.0.3\n      vite-plus:\n        specifier: catalog:vite-stack\n        version: 0.1.24(@types/node@25.9.2)(@voidzero-dev/vite-plus-core@0.1.24(@types/node@25.9.2)(esbuild@0.28.1)(jiti@2.7.0)(sass@1.108.1)(terser@5.51.2)(tsx@4.23.15)(typescript@6.0.3)(yaml@2.9.1))(esbuild@0.28.1)(happy-dom@21.0.4)(jiti@2.7.0)(sass@1.108.1)(terser@5.51.2)(tsx@4.23.15)(typescript@6.0.3)(yaml@2.9.1)\n      vue:\n        specifier: catalog:vue-production\n        version: 3.5.42(typescript@6.0.3)\n      vue-tsc:\n        specifier: catalog:typescript\n        version: 3.3.14(typescript@6.0.3)\n\n";
        let current_importer = "  npm/native-runtime:\n    dependencies:\n      '@vizejs/marquette':\n        specifier: workspace:*\n        version: link:../marquette\n    devDependencies:\n      '@types/node':\n        specifier: catalog:typescript\n        version: 25.9.2\n      '@vizejs/native':\n        specifier: workspace:*\n        version: link:../native\n      '@vizejs/vite-plugin':\n        specifier: workspace:*\n        version: link:../builder/vite\n      typescript:\n        specifier: catalog:typescript\n        version: 6.0.3\n      vite-plus:\n        specifier: 0.2.9\n        version: 0.2.9(@types/node@25.9.2)(@voidzero-dev/vite-plus-core@0.1.24(@types/node@25.9.2)(esbuild@0.28.1)(jiti@2.7.0)(sass@1.108.1)(terser@5.51.2)(tsx@4.23.15)(typescript@6.0.3)(yaml@2.9.1))(esbuild@0.28.1)(happy-dom@21.0.4)(jiti@2.7.0)(sass@1.108.1)(terser@5.51.2)(tsx@4.23.15)(typescript@6.0.3)(yaml@2.9.1)\n      vue:\n        specifier: catalog:vue-production\n        version: 3.5.42(typescript@6.0.3)\n      vue-tsc:\n        specifier: catalog:typescript\n        version: 3.3.14(typescript@6.0.3)\n\n";
        assert_eq!(current.matches(current_importer).count(), 1);
        let original = current.replacen(current_importer, previous_importer, 1);
        assert_eq!(support::hash(original.as_bytes()), ADMISSIONS[0].1);
        let previous = before_native_runtime_importer(LOCK, current.as_bytes()).unwrap();
        assert_eq!(
            before_native_runtime_importer(LOCK, original.as_bytes()).unwrap(),
            previous
        );
        for source in [&original, &current] {
            let changed = source.replacen("  npm/native-runtime:\n", "  npm/foreign-runtime:\n", 1);
            assert!(before_native_runtime_importer(LOCK, changed.as_bytes()).is_none());
            let changed = source.replacen("pythonia@1.2.6", "pythonia@0.0.0", 1);
            assert!(before_native_runtime_importer(LOCK, changed.as_bytes()).is_none());
        }
    }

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
