//! Entity-decoded dynamic prop values retain their authored diagnostic ranges.

use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

#[test]
fn dynamic_prop_entity_comments_keep_authored_diagnostics() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let app = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-prop-entities/App.vue.txt"
    );
    let child = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-prop-entities/Child.vue.txt"
    );
    let config = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-prop-entities/tsconfig.json.txt"
    );
    for vapor in [false, true] {
        let dialect = |source: &str| {
            if vapor {
                source.replace("<script setup ", "<script setup vapor ")
            } else {
                source.to_owned()
            }
        };
        let source = dialect(app);
        let child = dialect(child);
        let repaired = source.replace("state.missing", "state.label");
        let root = create_project_case(
            "component-dynamic-prop-entities",
            &[
                ("tsconfig.json", config),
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
        assert_eq!(diagnostics, [(11,24),(12,44),(7,24),(8,40),(9,46)].map(|(line,column)| ("src/App.vue".into(),Some(2339),vize_carton::cstr!("{line}:{column}:error Property 'missing' does not exist on type '{{ label: string; 雪: string; }}'."))), "vapor={vapor}");
    }
}
