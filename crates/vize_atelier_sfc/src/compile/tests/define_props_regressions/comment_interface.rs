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

#[test]
fn trailing_line_comments_preserve_runtime_props() {
    let reported = include_str!(
        "../../../../../../tests/_fixtures/differential/compiler/props-trailing-line-comment/App.vue.txt"
    );
    for declaration in ["interface Props", "type Props ="] {
        for (ending, newline) in [
            ("lf", "\n"),
            ("crlf", "\r\n"),
            ("cr", "\r"),
            ("line-separator", "\u{2028}"),
            ("paragraph-separator", "\u{2029}"),
        ] {
            let source = reported
                .replace("interface Props", declaration)
                .replace('\n', newline);
            let control = source.replace(" // note", "");
            for ssr in [false, true] {
                let options = SfcCompileOptions {
                    parse: SfcParseOptions {
                        filename: "Layout.vue".into(),
                        ..Default::default()
                    },
                    template: TemplateCompileOptions {
                        ssr,
                        ..Default::default()
                    },
                    ..Default::default()
                };
                let compile = |source: &str| {
                    let descriptor = parse_sfc(source, options.parse.clone()).unwrap();
                    let result = compile_sfc_for_adapter_with_project(
                        &descriptor,
                        options.clone(),
                        Default::default(),
                        Default::default(),
                        Default::default(),
                        SfcScriptOutputMode::SeparateTemplate,
                        Default::default(),
                        false,
                        None,
                    )
                    .unwrap();
                    assert!(result.errors.is_empty(), "{:?}", result.errors);
                    assert!(result.warnings.is_empty(), "{:?}", result.warnings);
                    result.code
                };
                let target = if ssr { "ssr" } else { "dom" };
                let expected = std::fs::read_to_string(
                    std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                        .join("../../tests/_fixtures/differential/compiler/props-trailing-line-comment")
                        .join(format!("{target}-{ending}.expected.txt")),
                )
                .unwrap();
                assert_eq!(compile(&control).as_str(), expected);
                assert_eq!(
                    compile(&source).as_str(),
                    expected,
                    "{declaration}, {newline:?}, ssr={ssr}"
                );
            }
        }
    }
}

#[test]
fn vue_ignore_excludes_only_the_annotated_interface_base() {
    let source = include_str!(
        "../../../../../../tests/_fixtures/differential/compiler/props-vue-ignore-extends/Layout.vue.txt"
    );
    let options = SfcCompileOptions {
        parse: SfcParseOptions {
            filename: "Layout.vue".into(),
            ..Default::default()
        },
        template: TemplateCompileOptions {
            ssr: true,
            ..Default::default()
        },
        ..Default::default()
    };
    let compile = |source: &str| {
        let descriptor = parse_sfc(source, options.parse.clone()).unwrap();
        compile_sfc_for_adapter_with_project(
            &descriptor,
            options.clone(),
            Default::default(),
            Default::default(),
            Default::default(),
            SfcScriptOutputMode::SeparateTemplate,
            Default::default(),
            false,
            None,
        )
    };
    let result = compile(source).expect("ignored base needs no runtime props");
    assert!(result.errors.is_empty(), "{:?}", result.errors);
    assert!(result.warnings.is_empty(), "{:?}", result.warnings);
    assert_eq!(
        result.code.as_str(),
        include_str!(
            "../../../../../../tests/_fixtures/differential/compiler/props-vue-ignore-extends/module.expected.txt"
        )
    );
    let unmarked = source.replace("/** @vue-ignore */ ", "");
    assert_eq!(
        compile(&unmarked).unwrap_err().code.as_deref(),
        Some("V_SFC_TYPE_RESOLUTION")
    );
}
