//! Authored terminal line comments must not swallow computed prop syntax.

use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

#[test]
fn dynamic_prop_terminal_comments_preserve_semantic_diagnostics() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let authored = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-prop-comments/App.vue.txt"
    );
    let child = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-prop-comments/Child.vue.txt"
    );
    // Exercise a real CRLF in the quoted attribute without introducing
    // mixed line endings into the registered source fixture.
    let authored = authored.replace("// crlf\n", "// crlf\r\n");
    for vapor in [false, true] {
        let source = if vapor {
            authored.replace("<script setup ", "<script setup vapor ")
        } else {
            authored.to_owned()
        };
        let child = if vapor {
            child.replace("<script setup ", "<script setup vapor ")
        } else {
            child.to_owned()
        };
        let repaired = source.replace("state.missing", "state.label");
        let root = create_project_case(
            "component-dynamic-prop-comments",
            &[
                (
                    "tsconfig.json",
                    include_str!(
                        "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-prop-comments/tsconfig.json.txt"
                    ),
                ),
                ("src/Child.vue", &child),
                ("src/App.vue", &repaired),
            ],
        );
        assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
        std::fs::write(root.join("src/App.vue"), &source).unwrap();
        let diagnostics = snapshot_project_diagnostics(&root).unwrap();
        std::fs::write(root.join("src/App.vue"), &repaired).unwrap();
        assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
        std::fs::remove_dir_all(root).unwrap();
        assert_eq!(
            diagnostics,
            [(10, 24), (12, 38), (13, 29), (14, 54), (15, 37), (7, 24), (8, 44), (9, 34)]
                .map(|(line, column)| (
                    "src/App.vue".into(),
                    Some(2339),
                    vize_carton::cstr!("{line}:{column}:error Property 'missing' does not exist on type '{{ label: string; 雪: string; }}'."),
                )),
            "vapor={vapor}",
        );
    }
}
