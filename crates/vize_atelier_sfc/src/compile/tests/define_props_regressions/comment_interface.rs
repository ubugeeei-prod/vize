use super::{SfcCompileOptions, SfcParseOptions, TemplateCompileOptions, parse_sfc};

use crate::{SfcScriptOutputMode, compile_sfc_for_adapter_with_project};

const REPORTED: &str = include_str!(
    "../../../../../../tests/_fixtures/differential/compiler/comment-props-interface-14323/App.vue.txt"
);

#[test]
fn reported_interface_props_ignore_comment_delimiters() {
    for comment in [
        "/** Maps `from` -> `to`. */",
        "/** a -> b */",
        "// 1) first",
        "/** a (b) c */",
        "/** a < b */",
        "/** plain */",
    ] {
        let source = REPORTED.replace("/** Maps `from` -> `to`. */", comment);
        for (ssr, expected) in [
            (
                false,
                include_str!(
                    "../../../../../../tests/_fixtures/differential/compiler/comment-props-interface-14323/dom.expected.txt"
                ),
            ),
            (
                true,
                include_str!(
                    "../../../../../../tests/_fixtures/differential/compiler/comment-props-interface-14323/ssr-app.expected.txt"
                ),
            ),
        ] {
            let parse = SfcParseOptions {
                filename: "App.vue".into(),
                ..Default::default()
            };
            let descriptor = parse_sfc(&source, parse.clone()).expect("reported SFC");
            let result = compile_sfc_for_adapter_with_project(
                &descriptor,
                SfcCompileOptions {
                    parse,
                    template: TemplateCompileOptions {
                        ssr,
                        ..Default::default()
                    },
                    ..Default::default()
                },
                Default::default(),
                Default::default(),
                Default::default(),
                SfcScriptOutputMode::SeparateTemplate,
                Default::default(),
                false,
                None,
            )
            .expect("compile interface props");
            assert!(result.errors.is_empty(), "{:?}", result.errors);
            assert!(result.warnings.is_empty(), "{:?}", result.warnings);
            assert_eq!(result.code.as_str(), expected, "{comment}, ssr={ssr}");
        }
    }
}
