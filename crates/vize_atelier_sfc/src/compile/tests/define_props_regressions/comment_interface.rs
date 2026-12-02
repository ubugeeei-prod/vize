use super::{SfcCompileOptions, SfcParseOptions, TemplateCompileOptions, compile_sfc, parse_sfc};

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
            let result = compile_sfc(
                &descriptor,
                SfcCompileOptions {
                    parse,
                    inline_template: false,
                    template: TemplateCompileOptions {
                        ssr,
                        ..Default::default()
                    },
                    ..Default::default()
                },
            )
            .expect("compile interface props");
            assert!(result.errors.is_empty(), "{:?}", result.errors);
            assert!(result.warnings.is_empty(), "{:?}", result.warnings);
            assert_eq!(result.code.as_str(), expected, "{comment}, ssr={ssr}");
        }
    }
}
