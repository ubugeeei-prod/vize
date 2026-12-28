//! The merged class/style copy must keep the same authored positions as the
//! per-prop assignment, even after ordinary comments have been removed.

use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;
use vize_shared_lib::{String, cstr};

const FIXTURE: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/commented-merged-class-style/App.vue.txt"
));
const CHILD: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/commented-merged-class-style/Child.vue.txt"
));

#[test]
fn commented_merged_class_style_preserves_exact_diagnostics() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let repaired = FIXTURE.replace("missing", "label");
    let project = create_project_case(
        "commented-merged-class-style",
        &[("src/Child.vue", CHILD), ("src/App.vue", &repaired)],
    );
    assert_eq!(snapshot_project_diagnostics(&project), Some(Vec::new()));
    std::fs::write(project.join("src/App.vue"), FIXTURE).unwrap();
    let expected: Vec<_> = ["11:7", "12:45", "6:53", "7:50", "8:33", "9:50"]
        .into_iter()
        .map(|position| {
            (
                String::from("src/App.vue"),
                Some(2339),
                cstr!("{position}:error Property 'missing' does not exist on type '{{ label: string; }}'."),
            )
        })
        .collect();
    assert_eq!(snapshot_project_diagnostics(&project), Some(expected));
    std::fs::write(project.join("src/App.vue"), repaired).unwrap();
    assert_eq!(snapshot_project_diagnostics(&project), Some(Vec::new()));
    let _ = std::fs::remove_dir_all(project);
}
