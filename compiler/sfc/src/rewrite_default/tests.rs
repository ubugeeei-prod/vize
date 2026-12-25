#![expect(clippy::disallowed_macros, reason = "insta and fixtures use format!")]
use super::rewrite_default;

#[test]
fn original_observation_keeps_complete_rewrite_text_and_runs_without_fallback_credit() {
    use super::{rewrite_default_traced, rewrite_default_traced_observed};
    use core::cell::Cell;
    use oxc_parser::ParseOptions;
    use oxc_span::SourceType;

    for (source, grammar, expected_callback) in [
        (
            "/* 日本 Ω */\r\nexport default { data() { return { value: 1 } } }",
            SourceType::mjs(),
            true,
        ),
        (
            "const state: { value: number } = { value: 1 }; export default { data() { return state } }",
            SourceType::ts(),
            true,
        ),
        (
            "export { value as default } from './value'",
            SourceType::mjs(),
            true,
        ),
        ("export default class Named {}", SourceType::ts(), true),
        (
            "export default function named() {}",
            SourceType::mjs(),
            true,
        ),
        ("export const value = 1", SourceType::mjs(), true),
        (
            "export default { data() { return { value: } } }",
            SourceType::mjs(),
            false,
        ),
        ("/* @flow */ super;", SourceType::mjs(), false),
        (
            "export default { badge() { return <span /> } }",
            SourceType::jsx(),
            false,
        ),
        (
            "const value = <number>1; export default { value }",
            SourceType::tsx(),
            false,
        ),
    ] {
        let expected = rewrite_default_traced(source, "_sfc_main", grammar);
        let original_arena = oxc_allocator::Allocator::default();
        let original = oxc_parser::Parser::new(&original_arena, source, grammar).parse();
        let untouched_ast = format!("{:?}", original.program);
        let called = Cell::new(false);
        let finished = Cell::new(false);
        let (actual, owned_length) = rewrite_default_traced_observed(
            source,
            "_sfc_main",
            grammar,
            |rewrite| {
                assert!(!finished.replace(true), "finish runs once: {source}");
                rewrite
            },
            |_, original| {
                assert!(
                    finished.get(),
                    "owned rewrite finishes before observing: {source}"
                );
                called.set(true);
                assert!(core::ptr::eq(original.source(), source));
                assert_eq!(format!("{:?}", original.program()), untouched_ast);
                assert_eq!(original.source_type(), grammar);
                assert_eq!(original.options(), ParseOptions::default());
                assert_eq!(
                    original.program().span,
                    oxc_span::Span::new(0, source.len() as u32)
                );
                original.source().len()
            },
        );
        assert_eq!(
            actual, expected,
            "complete text/default flag/source-map runs: {source}"
        );
        assert!(
            finished.get(),
            "recovery also finishes its rewrite: {source}"
        );
        assert_eq!(called.get(), expected_callback, "{source}");
        assert_eq!(
            owned_length,
            expected_callback.then_some(source.len()),
            "{source}"
        );
    }
}

#[test]
fn test_rewrite_default_object() {
    let (result, has_default) = rewrite_default("export default {}", "_sfc_main", false);
    assert!(has_default);
    insta::assert_snapshot!(result.as_str());
}

#[test]
fn test_rewrite_default_with_other_code() {
    let input = r#"
import { ref } from 'vue'

const count = ref(0)

export default {
  name: 'MyComponent'
}
"#;
    let (result, has_default) = rewrite_default(input, "_sfc_main", false);
    assert!(has_default);
    insta::assert_snapshot!(result.as_str());
}

#[test]
fn test_rewrite_default_class() {
    let (result, has_default) = rewrite_default("export default class Foo {}", "_sfc_main", false);
    assert!(has_default);
    insta::assert_snapshot!(result.as_str());
}

#[test]
fn test_rewrite_default_async_generator_function() {
    let (result, has_default) = rewrite_default(
        "export default async function* load() { yield await next() }",
        "_sfc_main",
        false,
    );
    assert!(has_default);
    insta::assert_snapshot!(result.as_str());
}

#[test]
fn test_no_default_export() {
    let (result, has_default) = rewrite_default("export const a = {}", "_sfc_main", false);
    assert!(!has_default);
    insta::assert_snapshot!(result.as_str());
}

#[test]
fn test_named_default_export() {
    let input = "const a = 1\nexport { a as default }";
    let (result, has_default) = rewrite_default(input, "_sfc_main", false);
    assert!(has_default);
    insta::assert_snapshot!(result.as_str());
}

#[test]
fn default_rewrites_preserve_statement_boundaries() {
    let cases = [
        (
            "export default {}; after()",
            "const _sfc_main = {}; after()",
        ),
        (
            "export default value; after()",
            "const _sfc_main = value; after()",
        ),
        (
            "export default class Named {} after()",
            "class Named {}\nconst _sfc_main = Named; after()",
        ),
        (
            "export default class {} after()",
            "const _sfc_main = class {}; after()",
        ),
        (
            "export default function named() {} after()",
            "function named() {}\nconst _sfc_main = named; after()",
        ),
        (
            "export default function() {} after()",
            "const _sfc_main = function() {}; after()",
        ),
        (
            "const value = {}; export { value as default }; after()",
            "const value = {}; const _sfc_main = value; after()",
        ),
        (
            "export { default } from './other'; after()",
            "import { default as __VUE_DEFAULT__ } from './other'\nconst _sfc_main = __VUE_DEFAULT__; after()",
        ),
        (
            "export default {}\n// next statement\nafter()",
            "const _sfc_main = {}\n// next statement\nafter()",
        ),
        (
            "export default class Named {}\n(after())",
            "class Named {}\nconst _sfc_main = Named;\n(after())",
        ),
        (
            "export default function named() {} [after()]",
            "function named() {}\nconst _sfc_main = named; [after()]",
        ),
        (
            "export default value\n(after())",
            "const _sfc_main = value\n(after())",
        ),
    ];
    let mut failures = Vec::new();
    for (source, expected) in cases {
        let (code, has_default) = rewrite_default(source, "_sfc_main", false);
        assert!(has_default);
        if code.as_str() != expected {
            failures.push(format!("{source}\nexpected: {expected}\nactual: {code}"));
        }
        let allocator = oxc_allocator::Allocator::default();
        let parsed =
            oxc_parser::Parser::new(&allocator, &code, oxc_span::SourceType::mjs()).parse();
        if parsed.panicked || !parsed.diagnostics.is_empty() {
            failures.push(format!("{source}\nparse errors: {:?}", parsed.diagnostics));
        }
    }
    assert_eq!(failures, Vec::<std::string::String>::new());
}

#[test]
fn default_export_statement_boundary_has_a_pinned_ssr_module() {
    let source = include_str!(
        "../../../../tests/_fixtures/differential/compiler/default-export-statement-boundary-11617/Layout.vue.txt"
    );
    let descriptor = crate::parse_sfc(source, crate::SfcParseOptions::default()).expect("SFC");
    let result = crate::compile_sfc(
        &descriptor,
        crate::SfcCompileOptions {
            parse: crate::SfcParseOptions {
                filename: "Layout.vue".into(),
                ..Default::default()
            },
            template: crate::TemplateCompileOptions {
                ssr: true,
                ..Default::default()
            },
            ..Default::default()
        },
    )
    .expect("compile");
    assert_eq!(result.errors.len(), 0);
    assert_eq!(
        result.code.as_str(),
        include_str!(
            "../../../../tests/_fixtures/differential/compiler/default-export-statement-boundary-11617/module.expected.txt"
        )
    );
}
