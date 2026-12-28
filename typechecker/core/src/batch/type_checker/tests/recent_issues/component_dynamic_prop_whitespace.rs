//! Dynamic computed prop values must map to the authored expression bytes.

use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

#[test]
fn dynamic_prop_value_ranges_follow_authored_whitespace() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let source = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-prop-whitespace-range/App.vue.txt"
    );
    let child = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-prop-whitespace-range/Child.vue.txt"
    );
    for (name, app, child) in [
        ("normal", source.to_owned(), child.to_owned()),
        (
            "vapor",
            source.replace(
                "<script setup lang=\"ts\">",
                "<script setup lang=\"ts\" vapor>",
            ),
            child.replace(
                "<script setup lang=\"ts\">",
                "<script setup lang=\"ts\" vapor>",
            ),
        ),
    ] {
        check_ranges(name, &app, &child);
    }
}

fn check_ranges(name: &str, source: &str, child: &str) {
    let repaired = source.replace("state.missing", "state.label");
    let root = create_project_case(
        &vize_carton::cstr!("component-dynamic-prop-whitespace-range-{name}"),
        &[
            (
                "tsconfig.json",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-prop-whitespace-range/tsconfig.json.txt"
                ),
            ),
            ("src/Child.vue", child),
            ("src/App.vue", &repaired),
        ],
    );
    assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
    std::fs::write(root.join("src/App.vue"), source).unwrap();
    let diagnostics = snapshot_project_diagnostics(&root).unwrap();
    std::fs::write(root.join("src/App.vue"), &repaired).unwrap();
    assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
    std::fs::remove_dir_all(root).unwrap();
    assert_eq!(
        diagnostics,
        [(10, 24), (12, 18), (13, 25), (14, 37), (7, 27), (9, 10)].map(|(line, column)| (
            "src/App.vue".into(),
            Some(2339),
            vize_carton::cstr!("{line}:{column}:error Property 'missing' does not exist on type '{{ label: string; 雪: string; }}'."),
        )),
    );
}
