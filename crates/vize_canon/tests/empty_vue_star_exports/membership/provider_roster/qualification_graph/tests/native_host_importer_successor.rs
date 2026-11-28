use super::*;

#[test]
fn native_fixture_importer_requires_the_complete_authenticated_predecessor() {
    let lock = fs::read(support::repository().join("pnpm-lock.yaml")).unwrap();
    let lock = crate::package_task_history::before_native_runtime_importer("pnpm-lock.yaml", &lock)
        .unwrap_or(lock);
    let package = fs::read(support::repository().join("package.json")).unwrap();
    let previous_lock =
        crate::package_task_history::before_native_host_importer("pnpm-lock.yaml", &lock).unwrap();
    let root = super::super::super::load();
    let predecessor = authorize(&root, &previous_lock, &package).unwrap().unwrap();
    let current = authorize(&root, &lock, &package).unwrap().unwrap();
    assert_eq!(
        current["kind"],
        "exact-provider-qualification-native-host-importer-successor"
    );
    assert_eq!(current["nativeAcceptanceCredit"], false);
    assert_eq!(
        current["previousQualificationLock"],
        predecessor["finalQualificationLock"]
    );
    assert_eq!(
        current["finalQualificationPackage"],
        predecessor["finalQualificationPackage"]
    );
    assert_eq!(
        current["workspaceManifest"],
        predecessor["workspaceManifest"]
    );
    assert!(bound(
        &current["finalQualificationLock"],
        "pnpm-lock.yaml",
        &lock
    ));
    assert!(bound(
        &current["previousQualificationLock"],
        "pnpm-lock.yaml",
        &previous_lock
    ));
    let mut changed = predecessor.clone();
    changed["finalQualificationLock"]["sha256"] = json!(support::hash(b"foreign"));
    assert!(
        crate::package_task_history::native_host_qualification_successor(
            &changed,
            &previous_lock,
            &lock
        )
        .is_err()
    );
    let mut changed = lock.clone();
    changed.push(b'\n');
    assert!(
        crate::package_task_history::native_host_qualification_successor(
            &predecessor,
            &previous_lock,
            &changed
        )
        .is_err()
    );
}
