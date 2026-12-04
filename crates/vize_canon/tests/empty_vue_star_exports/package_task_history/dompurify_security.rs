//! Reconstruct only the exact DOMPurify security transition, without native credit.
use crate::support;
use serde_json::Value;

fn record() -> Value {
    let bytes = std::fs::read(
        support::repository()
            .join("tests/_fixtures/tooling/dompurify-security-transition-20261204.json"),
    )
    .unwrap();
    assert_eq!(
        support::hash(&bytes),
        "ab8ee428c5de46f3a4eeb1824e20e125c98ff74ec2cd84a57dcbfcb062d7b798"
    );
    let value: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(value["schema"], "vize.auditDependencyTransition.v1");
    assert_eq!(value["nativeAcceptanceCredit"], false);
    value
}

fn exact_security_delta(path: &str, current: &[u8], previous: &[u8]) -> bool {
    let Ok(mut expected) = String::from_utf8(previous.to_vec()) else {
        return false;
    };
    let edits: &[(&str, &str, usize)] = match path {
        "pnpm-workspace.yaml" => &[("  dompurify: \"3.4.17\"\n", "  dompurify: \"3.4.18\"\n", 1)],
        "pnpm-lock.yaml" => &[
            ("dompurify: 3.4.17\n", "dompurify: 3.4.18\n", 3),
            ("dompurify@3.4.17:\n", "dompurify@3.4.18:\n", 2),
            (
                "sha512-B/pSlYVHQ58kqISD/yDjuJ1yfzI34m1gF4lAod2bwSRhiN4K5Cl3H8Af7hqB2PmTL911tdEudnnXn5FnhRoz0w==",
                "sha512-ofe3wI/uNm68HInABYFJYqQxRw1EaKAjNdrFVKqjUY+UZurvNd2L/HuQe097s/4RivWiZyP6tT7aoT8atjfhwg==",
                1,
            ),
        ],
        _ => return false,
    };
    for &(before, after, count) in edits {
        if expected.matches(before).count() != count {
            return false;
        }
        expected = expected.replace(before, after);
    }
    expected.as_bytes() == current
}

fn reconstruct(entry: &Value, path: &str, current: &[u8], previous: &[u8]) -> Option<Vec<u8>> {
    (entry["path"] == path
        && entry["after"]["bytes"].as_u64()? == u64::try_from(current.len()).ok()?
        && entry["after"]["sha256"] == support::hash(current)
        && entry["before"]["bytes"].as_u64()? == u64::try_from(previous.len()).ok()?
        && entry["before"]["sha256"] == support::hash(previous)
        && exact_security_delta(path, current, previous))
    .then(|| previous.to_vec())
}

fn before_library_security(path: &str, body: &[u8]) -> Option<Vec<u8>> {
    let (current, previous) = match path {
        "pnpm-lock.yaml" => (
            "85daf9f5074413ddfceadb2bbeb71cf222da8509525eb08f9188fb32320f139c",
            "d1d3e24b134f8a89ddf8d1c8180e7c2e62d0ea98d22a650518f368756d83e79f",
        ),
        "pnpm-workspace.yaml" => (
            "948ecdeddca205c2f2c44f8069ae1999d65cd8c2d5ce89019590c7ad442b2cde",
            "6193e863563f8a6130726efcd4eed6eacea5574bdf67b6bf8cd88cc02a143d2a",
        ),
        _ => return None,
    };
    if support::hash(body) != current {
        return None;
    }
    let bytes = std::fs::read(
        support::repository()
            .join("tests/_fixtures/tooling/lib-security-update")
            .join(format!("{path}.before.txt")),
    )
    .ok()?;
    (support::hash(&bytes) == previous).then_some(bytes)
}

pub(super) fn before_dompurify_security(path: &str, body: &[u8]) -> Option<Vec<u8>> {
    let distribution = super::source_distribution::before_source_distribution(path, body);
    let body = distribution.as_deref().unwrap_or(body);
    let security = before_library_security(path, body);
    let body = security.as_deref().unwrap_or(body);
    let retired = super::audit_dependencies::before_package_retirement(path, body);
    let body = retired.as_deref().unwrap_or(body);
    let record = record();
    let entry = record["files"]
        .as_array()?
        .iter()
        .find(|entry| entry["path"] == path)?;
    let previous = std::fs::read(
        support::repository()
            .join("tests/_fixtures/byte-custody")
            .join(path),
    )
    .ok()?;
    reconstruct(entry, path, body, &previous)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_security_transition_preserves_both_complete_predecessors() {
        for entry in record()["files"].as_array().unwrap() {
            let path = entry["path"].as_str().unwrap();
            let current = std::fs::read(support::repository().join(path)).unwrap();
            let previous = before_dompurify_security(path, &current).unwrap();
            assert_eq!(support::hash(&previous), entry["before"]["sha256"]);
            assert_eq!(
                super::super::before_audit_dependencies(path, &current),
                super::super::before_audit_dependencies(path, &previous)
            );
            assert!(super::super::before_audit_dependencies(path, &current).is_some());
            assert!(before_dompurify_security(path, &previous).is_none());
            assert!(before_dompurify_security("foreign", &current).is_none());
            let mut changed = current.clone();
            changed.push(b'\n');
            assert!(before_dompurify_security(path, &changed).is_none());
            let mut changed = current;
            changed[0] ^= 1;
            assert!(before_dompurify_security(path, &changed).is_none());
            let mut forged = entry.clone();
            forged["after"]["bytes"] = Value::from(changed.len());
            forged["after"]["sha256"] = Value::from(support::hash(&changed));
            assert!(reconstruct(&forged, path, &changed, &previous).is_none());
        }
    }

    #[test]
    fn changed_security_bindings_and_frozen_bytes_cannot_create_history() {
        for entry in record()["files"].as_array().unwrap() {
            let path = entry["path"].as_str().unwrap();
            let current = std::fs::read(support::repository().join(path)).unwrap();
            let previous = before_dompurify_security(path, &current).unwrap();
            for (side, field) in [
                ("before", "sha256"),
                ("before", "bytes"),
                ("after", "sha256"),
                ("after", "bytes"),
            ] {
                let mut changed = entry.clone();
                changed[side][field] = Value::Null;
                assert!(reconstruct(&changed, path, &current, &previous).is_none());
            }
            let text = std::str::from_utf8(&current).unwrap();
            for (before, after) in [("3.4.18", "3.4.19"), ("ofe3wI/uNm68", "ofe3wI/uNm69")] {
                if !text.contains(before) {
                    continue;
                }
                let changed = text.replacen(before, after, 1).into_bytes();
                let mut forged = entry.clone();
                forged["after"]["bytes"] = Value::from(changed.len());
                forged["after"]["sha256"] = Value::from(support::hash(&changed));
                assert!(reconstruct(&forged, path, &changed, &previous).is_none());
            }
            let mut changed = previous;
            changed[0] ^= 1;
            assert!(reconstruct(entry, path, &current, &changed).is_none());
            assert!(reconstruct(entry, "foreign", &current, &changed).is_none());
        }
    }
}
