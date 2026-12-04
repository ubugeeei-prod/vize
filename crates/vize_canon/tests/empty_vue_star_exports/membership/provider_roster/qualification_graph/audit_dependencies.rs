//! Admit the exact audited dependency graph without claiming native evidence.
use super::{Checked, Value, WORKSPACE, bound, fs, json, support};

pub(super) fn historical_workspace() -> std::io::Result<Vec<u8>> {
    let current = fs::read(support::repository().join(WORKSPACE))?;
    Ok(
        crate::package_task_history::before_audit_dependencies(WORKSPACE, &current)
            .unwrap_or(current),
    )
}

pub(super) fn authorize(previous: &Value, lock: &[u8], package: &[u8]) -> Checked<Option<Value>> {
    if let Some(previous_lock) =
        crate::package_task_history::before_audit_dependencies("pnpm-lock.yaml", lock)
    {
        let predecessor = super::authorize(previous, &previous_lock, package)?
            .ok_or("the audited dependency graph requires its complete historical predecessor")?;
        let workspace = fs::read(support::repository().join(WORKSPACE))
            .map_err(|_| "complete audited workspace manifest")?;
        let previous_workspace =
            crate::package_task_history::before_audit_dependencies(WORKSPACE, &workspace)
                .ok_or("complete audited workspace predecessor")?;
        if !bound(
            &predecessor["finalQualificationLock"],
            "pnpm-lock.yaml",
            &previous_lock,
        ) || !bound(
            &predecessor["workspaceManifest"],
            WORKSPACE,
            &previous_workspace,
        ) {
            return Err("exact audited dependency predecessor");
        }
        return Ok(Some(json!({
            "version": 1,
            "kind": "exact-provider-qualification-audited-dependencies-successor",
            "nativeAcceptanceCredit": false,
            "previousQualificationLock": predecessor["finalQualificationLock"],
            "finalQualificationLock": { "path": "pnpm-lock.yaml", "bytes": lock.len(), "sha256": support::hash(lock) },
            "finalQualificationPackage": predecessor["finalQualificationPackage"],
            "previousWorkspaceManifest": predecessor["workspaceManifest"],
            "workspaceManifest": { "path": WORKSPACE, "bytes": workspace.len(), "sha256": support::hash(&workspace) },
            "scope": "glob 14.0.6, cross-spawn 7.1.0, transitive vite-plus 1.5.1, minimatch 11.0.10, ws 8.23.1, terser 5.51.4, tar 8.0.4, the supported Vue 3.6 runtime at 3.6.0-rc.17; retired application package importer and private host dependency removal; historical byte reconstruction only",
        })));
    }
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn audited_graph_keeps_the_complete_predecessor_without_native_credit() {
        let lock = fs::read(support::repository().join("pnpm-lock.yaml")).unwrap();
        let package = fs::read(support::repository().join("package.json")).unwrap();
        let previous = super::super::super::load();
        let update = authorize(&previous, &lock, &package).unwrap().unwrap();
        assert_eq!(
            update["kind"],
            "exact-provider-qualification-audited-dependencies-successor"
        );
        assert_eq!(update["nativeAcceptanceCredit"], false);
        assert!(bound(
            &update["finalQualificationLock"],
            "pnpm-lock.yaml",
            &lock
        ));
        let mut changed = lock;
        changed.push(b'\n');
        assert_eq!(authorize(&previous, &changed, &package).unwrap(), None);
    }
}
