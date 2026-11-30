//! A stopping server removes the sessions shutdown left empty, and only those.

use super::{RETAINED_FAILURE, create_storage_in, idle_retirement::retire_idle_in};

fn names(base: &std::path::Path) -> Vec<std::string::String> {
    let mut found: Vec<_> = std::fs::read_dir(base)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    found.sort();
    found
}

#[test]
fn only_sessions_holding_nothing_but_their_lock_are_retired() {
    let base = tempfile::tempdir().unwrap();
    let idle = create_storage_in(base.path()).unwrap();
    let busy = create_storage_in(base.path()).unwrap();
    let retained = create_storage_in(base.path()).unwrap();
    let path =
        |storage: &super::EditorStorage| storage.directory.as_ref().unwrap().path().to_path_buf();
    let (idle_path, busy_path, retained_path) = (path(&idle), path(&busy), path(&retained));
    // A mirrored checker input keeps its session in use.
    std::fs::create_dir(busy_path.join("projects")).unwrap();
    std::fs::write(
        busy_path.join("projects/App.vue.ts"),
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/",
            "editor-idle-session-retirement/App.vue.ts.txt"
        )),
    )
    .unwrap();
    std::fs::write(retained_path.join(RETAINED_FAILURE), "").unwrap();
    // A session of another base is never touched.
    let other_base = tempfile::tempdir().unwrap();
    let other = create_storage_in(other_base.path()).unwrap();
    let other_path = path(&other);

    retire_idle_in(base.path());

    assert!(!idle_path.exists());
    assert_eq!(names(&busy_path), [".session.lock", "projects"]);
    assert_eq!(
        names(&retained_path),
        [".retained-after-failed-shutdown", ".session.lock"]
    );
    assert_eq!(names(&other_path), [".session.lock"]);
    // The owner's own drop later finds nothing to remove and does not fail.
    drop(idle);
    drop(busy);
    drop(retained);
    drop(other);
    assert_eq!(names(base.path()), [".gc.lock"]);
    assert!(!other_path.exists());
}
