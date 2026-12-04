//! Preserve the complete dependency predecessor when adding application source workspaces.
//! This edge grants no native qualification credit to the new dependency graph.
use crate::support;
use serde_json::Value;

const DIRECTORY: &str = "tests/_fixtures/tooling/application-lib-dependencies";

fn record() -> Value {
    let bytes = std::fs::read(
        support::repository()
            .join(DIRECTORY)
            .join("transition.json"),
    )
    .unwrap();
    assert_eq!(
        support::hash(&bytes),
        "f48f2ccfac743dfd23f6f23c4313bb06ac1845145d0a64a22c208e412691c751"
    );
    let record: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(record["schema"], "vize.sourceLibraryImporters.v1");
    assert_eq!(record["nativeAcceptanceCredit"], false);
    record
}

pub(super) fn before_application_sources(path: &str, body: &[u8]) -> Option<Vec<u8>> {
    if path != "pnpm-lock.yaml" {
        return None;
    }
    let record = record();
    if record["after"]["path"] != path
        || record["after"]["bytes"].as_u64()? != body.len() as u64
        || record["after"]["sha256"] != support::hash(body)
    {
        return None;
    }
    let previous = std::fs::read(
        support::repository()
            .join(DIRECTORY)
            .join("pnpm-lock.yaml.before.txt"),
    )
    .ok()?;
    (record["before"]["bytes"].as_u64()? == previous.len() as u64
        && record["before"]["sha256"] == support::hash(&previous))
    .then_some(previous)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_source_importer_edge_preserves_all_existing_dependency_history() {
        let current = std::fs::read(support::repository().join("pnpm-lock.yaml")).unwrap();
        let previous = before_application_sources("pnpm-lock.yaml", &current).unwrap();
        assert_eq!(
            support::hash(&previous),
            "90b83e6b5324aa048614ab3b4eb5eba6de5e91a5589e778f96c4d5ebd472e6cf"
        );
        assert_eq!(
            super::super::before_audit_dependencies("pnpm-lock.yaml", &current),
            super::super::before_audit_dependencies("pnpm-lock.yaml", &previous)
        );
        assert!(super::super::before_audit_dependencies("pnpm-lock.yaml", &current).is_some());
        assert!(before_application_sources("pnpm-lock.yaml", &previous).is_none());
        assert!(before_application_sources("foreign", &current).is_none());
        let mut appended = current.clone();
        appended.push(b'\n');
        assert!(before_application_sources("pnpm-lock.yaml", &appended).is_none());
        let mut changed = current;
        changed[0] ^= 1;
        assert!(before_application_sources("pnpm-lock.yaml", &changed).is_none());
    }
}
