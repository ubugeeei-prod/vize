use super::super::{
    BatchTypeChecker, TypeChecker, create_project_case, relative_path, resolve_test_tsgo_binary,
};
use vize_shared_lib::{String, cstr};

/// CSS `v-bind()` arguments read the template scope the SFC compiler reads
/// them from: an undeclared name and a missing member are reported at their
/// bytes inside `<style>`, while setup bindings, unwrapped refs, props, globals
/// and commented-out calls stay valid. Options API components keep their
/// arguments unchecked. `vize check` and the editor turn the Options API
/// surface on by default, so the checks hold with it on and off.
#[test]
fn style_v_bind_arguments_are_checked_in_the_template_scope() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let cases: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/style-v-bind-checks/cases.json"
    ))
    .unwrap();
    let mut expected: Vec<_> = cases["cases"][0]["diagnostics"]
        .as_array()
        .unwrap()
        .iter()
        .map(|diagnostic| {
            (
                String::from(diagnostic["file"].as_str().unwrap()),
                Some(u32::try_from(diagnostic["code"].as_u64().unwrap()).unwrap()),
                cstr!(
                    "{}:{}:error {}",
                    diagnostic["line"],
                    diagnostic["column"],
                    diagnostic["message"].as_str().unwrap()
                ),
            )
        })
        .collect();
    expected.sort();
    for options_api in [false, true] {
        for newline in ["\n", "\r\n"] {
            let style = include_str!(
                "../../../../../../../tests/_fixtures/differential/typechecker/style-v-bind-checks/StyleVBind.vue.txt"
            )
            .replace('\n', newline);
            let options = include_str!(
                "../../../../../../../tests/_fixtures/differential/typechecker/style-v-bind-checks/OptionsVBind.vue.txt"
            )
            .replace('\n', newline);
            let root = create_project_case(
                "style-v-bind-checks",
                &[
                    (
                        "tsconfig.json",
                        include_str!(
                            "../../../../../../../tests/_fixtures/differential/typechecker/style-v-bind-checks/tsconfig.json.txt"
                        ),
                    ),
                    ("src/StyleVBind.vue", style.as_str()),
                    ("src/OptionsVBind.vue", options.as_str()),
                ],
            );
            let mut checker = BatchTypeChecker::new(&root).unwrap();
            if options_api {
                checker.enable_options_api();
            }
            checker.scan_project().unwrap();
            let result = checker.check_project().unwrap();
            let mut diagnostics: Vec<_> = result
                .diagnostics
                .iter()
                .map(|diagnostic| {
                    (
                        relative_path(&root, &diagnostic.file),
                        diagnostic.code,
                        cstr!(
                            "{}:{}:error {}",
                            diagnostic.line + 1,
                            diagnostic.column + 1,
                            diagnostic.message
                        ),
                    )
                })
                .collect();
            diagnostics.sort();
            std::fs::remove_dir_all(root).unwrap();
            assert_eq!(diagnostics, expected, "options_api={options_api}");
        }
    }
}

/// CSS block comments are expression trivia, not TypeScript suppression directives.
#[test]
fn style_v_bind_block_comments_keep_diagnostic_ownership() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let authored = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/style-v-bind-block-comments/App.vue.txt"
    );
    let mut expected = [
        (7, 38),
        (8, 24),
        (9, 24),
        (10, 32),
        (11, 32),
        (12, 35),
        (20, 24),
        (21, 41),
        (22, 24),
        (23, 24),
        (25, 24),
    ]
    .map(|(line, column)| {
        (
            "src/App.vue".into(),
            Some(2339),
            cstr!(
                "{}:{}:error Property 'missing' does not exist on type '{{ color: string; }}'.",
                line,
                column
            ),
        )
    });
    expected.sort();
    for vapor in [false, true] {
        for newline in ["\n", "\r\n"] {
            let app = if vapor {
                authored.replace("<script setup ", "<script setup vapor ")
            } else {
                authored.to_owned()
            }
            .replace('\n', newline);
            let repaired = app.replace("theme.missing", "theme.color");
            let root = create_project_case(
                "style-v-bind-block-comments",
                &[
                    (
                        "tsconfig.json",
                        include_str!(
                            "../../../../../../../tests/_fixtures/differential/typechecker/style-v-bind-block-comments/tsconfig.json.txt"
                        ),
                    ),
                    ("src/App.vue", repaired.as_str()),
                ],
            );
            assert_eq!(super::snapshot_project_diagnostics(&root).unwrap(), []);
            std::fs::write(root.join("src/App.vue"), &app).unwrap();
            assert_eq!(
                super::snapshot_project_diagnostics(&root).unwrap(),
                expected
            );
            std::fs::write(root.join("src/App.vue"), &repaired).unwrap();
            assert_eq!(super::snapshot_project_diagnostics(&root).unwrap(), []);
            std::fs::remove_dir_all(root).unwrap();
        }
    }
}
