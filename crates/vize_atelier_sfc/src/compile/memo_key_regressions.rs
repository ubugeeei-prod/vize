use super::compile_sfc;
use crate::types::SfcCompileOptions;
use crate::{SfcParseOptions, parse_sfc};

#[test]
fn reported_memo_key_keeps_compound_expression_precedence() {
    let reported = include_str!(
        "../../../../tests/_fixtures/differential/compiler/memo-compound-key-14313/Layout.vue.txt"
    );
    let expected = include_str!(
        "../../../../tests/_fixtures/differential/compiler/memo-compound-key-14313/dom.expected.txt"
    );
    for key in [
        "order.id ?? index",
        "order.id || index",
        "c ? order.id : index",
        "order.id &amp;&amp; index",
        "(order.id, index)",
    ] {
        let source = reported.replace("order.id ?? index", key);
        let parse = SfcParseOptions {
            filename: "Layout.vue".into(),
            ..Default::default()
        };
        let descriptor = parse_sfc(&source, parse.clone()).expect("reported SFC");
        let result = compile_sfc(
            &descriptor,
            SfcCompileOptions {
                parse,
                ..Default::default()
            },
        )
        .expect("compile memo");
        let decoded = key.replace("&amp;", "&").replace("c ?", "_ctx.c ?");
        assert!(result.errors.is_empty(), "{:?}", result.errors);
        assert!(result.warnings.is_empty(), "{:?}", result.warnings);
        assert_eq!(
            result.code.as_str(),
            expected.replace("order.id ?? index", &decoded)
        );
        let allocator = vize_carton::Allocator::new();
        let parsed =
            oxc_parser::Parser::new(&allocator, &result.code, oxc_span::SourceType::mjs()).parse();
        assert!(parsed.diagnostics.is_empty(), "{:?}", parsed.diagnostics);
    }
}

#[test]
fn reported_compiler_inputs_match_complete_published_ssr_controls() {
    for (source, expected) in [
        (
            include_str!(
                "../../../../tests/_fixtures/differential/compiler/comment-union-props-14312/Layout.vue.txt"
            ),
            include_str!(
                "../../../../tests/_fixtures/differential/compiler/comment-union-props-14312/module.expected.txt"
            ),
        ),
        (
            include_str!(
                "../../../../tests/_fixtures/differential/compiler/memo-compound-key-14313/Layout.vue.txt"
            ),
            include_str!(
                "../../../../tests/_fixtures/differential/compiler/memo-compound-key-14313/module.expected.txt"
            ),
        ),
    ] {
        let parse = SfcParseOptions {
            filename: "Layout.vue".into(),
            ..Default::default()
        };
        let descriptor = parse_sfc(source, parse.clone()).expect("reported SFC");
        let result = compile_sfc(
            &descriptor,
            SfcCompileOptions {
                parse,
                template: crate::types::TemplateCompileOptions {
                    ssr: true,
                    ..Default::default()
                },
                ..Default::default()
            },
        )
        .expect("compile SSR control");
        assert!(result.errors.is_empty(), "{:?}", result.errors);
        assert!(result.warnings.is_empty(), "{:?}", result.warnings);
        assert_eq!(result.code.as_str(), expected);
    }
}
