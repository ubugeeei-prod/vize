use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

/// CSS `v-bind()` arguments read the template scope the SFC compiler reads
/// them from: an undeclared name and a missing member are reported at their
/// bytes inside `<style>`, while setup bindings, unwrapped refs, props, globals
/// and commented-out calls stay valid. Options API components keep their
/// arguments unchecked.
#[test]
fn style_v_bind_arguments_are_checked_in_the_template_scope() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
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
        let diagnostics = snapshot_project_diagnostics(&root).unwrap();
        std::fs::remove_dir_all(root).unwrap();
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
                    vize_carton::String::from(diagnostic["file"].as_str().unwrap()),
                    Some(u32::try_from(diagnostic["code"].as_u64().unwrap()).unwrap()),
                    vize_carton::cstr!(
                        "{}:{}:error {}",
                        diagnostic["line"],
                        diagnostic["column"],
                        diagnostic["message"].as_str().unwrap()
                    ),
                )
            })
            .collect();
        // snapshot_project_diagnostics orders complete tuples by file, code and message.
        expected.sort();
        assert_eq!(diagnostics, expected);
    }
}
