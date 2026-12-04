//! Preserve historical provider evidence across dependency fixes and package retirement.
//! These inverses grant no native acceptance credit to the changed graph.
use crate::support;
use serde_json::Value;

fn record() -> Value {
    let bytes = std::fs::read(
        support::repository()
            .join("tests/_fixtures/tooling/third-party-triage-audit-20261201.json"),
    )
    .unwrap();
    assert_eq!(
        support::hash(&bytes),
        "7a9837e6db000bdacc5a2aba11fbc8c5e431ad0c32f52a9cea30da57724cf933"
    );
    let value: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(value["schema"], "vize.auditDependencyTransition.v1");
    assert_eq!(value["nativeAcceptanceCredit"], false);
    value
}

pub(super) fn before_package_retirement(path: &str, body: &[u8]) -> Option<Vec<u8>> {
    if path != "pnpm-lock.yaml"
        || support::hash(body) != "d1d3e24b134f8a89ddf8d1c8180e7c2e62d0ea98d22a650518f368756d83e79f"
    {
        return None;
    }
    let previous = std::fs::read(
        support::repository()
            .join("tests/_fixtures/tooling/retired-application-contract/pnpm-lock.yaml.before.txt"),
    )
    .ok()?;
    (support::hash(&previous) == "24665ef7e98026fee362254627a6ed617aa70a32a5edd59d40767ba45fdb70ae")
        .then_some(previous)
}

pub(crate) fn before_audit_dependencies(path: &str, body: &[u8]) -> Option<Vec<u8>> {
    let successor = super::dompurify_security::before_dompurify_security(path, body);
    let body = successor.as_deref().unwrap_or(body);
    let record = record();
    let entry = record["files"]
        .as_array()?
        .iter()
        .find(|entry| entry["path"] == path)?;
    if entry["after"]["bytes"].as_u64()? != body.len() as u64
        || entry["after"]["sha256"] != support::hash(body)
    {
        return None;
    }
    let previous = std::fs::read(
        support::repository()
            .join("tests/_fixtures/byte-custody")
            .join(format!("{path}.txt")),
    )
    .ok()?;
    (entry["before"]["bytes"].as_u64()? == previous.len() as u64
        && entry["before"]["sha256"] == support::hash(&previous))
    .then_some(previous)
}

pub(crate) fn historical_lock_before_audit_dependencies() -> Vec<u8> {
    let current = std::fs::read(support::repository().join("pnpm-lock.yaml")).unwrap();
    before_audit_dependencies("pnpm-lock.yaml", &current).unwrap_or(current)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn historical_bytes_are_bound_to_the_complete_current_graph() {
        for entry in record()["files"].as_array().unwrap() {
            let path = entry["path"].as_str().unwrap();
            let current = std::fs::read(support::repository().join(path)).unwrap();
            let previous = before_audit_dependencies(path, &current).unwrap();
            assert_eq!(support::hash(&previous), entry["before"]["sha256"]);
            assert!(before_audit_dependencies(path, &previous).is_none());
            assert!(before_audit_dependencies("foreign", &current).is_none());
            let mut changed = current;
            changed.push(b'\n');
            assert!(before_audit_dependencies(path, &changed).is_none());
        }
    }
}
