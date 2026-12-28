//! A retained terminal handler comment cannot consume generated delimiters.

use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

#[test]
fn terminal_line_comments_keep_handler_diagnostics() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let source = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/event-handler-terminal-line-comment/App.vue.txt"
    );
    let child = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/event-handler-terminal-line-comment/Child.vue.txt"
    );
    for (name, app, child) in [
        ("vdom", source.to_owned(), child.to_owned()),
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
        check_case(name, &app, &child);
    }
}

fn check_case(name: &str, source: &str, child: &str) {
    let repaired = source
        .replace("value.missing", "value.toUpperCase()")
        .replace("$event.missing", "$event.toUpperCase()")
        .replace("state.missing", "state.label");
    let root = create_project_case(
        &vize_carton::cstr!("event-handler-terminal-comment-{name}"),
        &[
            (
                "tsconfig.json",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/event-handler-terminal-line-comment/tsconfig.json.txt"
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
        [
            (
                "src/App.vue".into(),
                Some(2339),
                "10:33:error Property 'missing' does not exist on type '{ label: string; }'."
                    .into()
            ),
            (
                "src/App.vue".into(),
                Some(2339),
                "7:32:error Property 'missing' does not exist on type 'string'.".into()
            ),
            (
                "src/App.vue".into(),
                Some(2339),
                "8:31:error Property 'missing' does not exist on type 'string'.".into()
            ),
            (
                "src/App.vue".into(),
                Some(2339),
                "9:31:error Property 'missing' does not exist on type '{ label: string; }'.".into()
            ),
        ]
    );
}
