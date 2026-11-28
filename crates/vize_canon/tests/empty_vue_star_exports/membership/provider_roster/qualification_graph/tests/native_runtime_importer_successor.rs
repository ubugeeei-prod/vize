use super::*;

#[test]
fn native_runtime_importer_requires_the_complete_authenticated_predecessor() {
    let lock = fs::read(support::repository().join("pnpm-lock.yaml")).unwrap();
    let package = fs::read(support::repository().join("package.json")).unwrap();
    let previous_lock =
        crate::package_task_history::before_native_runtime_importer("pnpm-lock.yaml", &lock)
            .unwrap();
    let root = super::super::super::load();
    let predecessor = authorize(&root, &previous_lock, &package).unwrap().unwrap();
    let current = authorize(&root, &lock, &package).unwrap().unwrap();
    assert_eq!(
        current["kind"],
        "exact-provider-qualification-native-runtime-importer-successor"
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
    let mut forged = predecessor.clone();
    forged["finalQualificationLock"]["sha256"] = json!(support::hash(b"foreign"));
    assert!(
        crate::package_task_history::native_runtime_qualification_successor(
            &forged,
            &previous_lock,
            &lock
        )
        .is_err()
    );
    let mut changed = lock.clone();
    changed.push(b'\n');
    assert!(
        crate::package_task_history::native_runtime_qualification_successor(
            &predecessor,
            &previous_lock,
            &changed
        )
        .is_err()
    );
}
