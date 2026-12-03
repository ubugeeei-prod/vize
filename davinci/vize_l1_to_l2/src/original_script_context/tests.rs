use super::{OriginalJavaScriptContext, ScriptContextError};
use oxc_span::SourceType;
use vize_l0::{Allocator, SourceRoot, cstr};
use vize_l1::embed::authored_program::AuthoredProgram;

#[test]
fn original_jsdoc_module_and_global_binding_spans_survive_without_reparsing() {
    let script = r#"import { ref as makeRef } from 'vue';
/** @type {import('vue').Ref<never[]>} */
const rows = makeRef([]);
const { key: [first, ...tail] } = source;
const \u0061 = 1;
function local() { const nested = 1; }
class View {}
export { rows as exposed };
"#;
    let source = cstr!("<!--🧪-->\r\n<script setup>{script}</script>");
    let offset = source.find(script).unwrap();
    let block = SourceRoot::new(&source)
        .unwrap()
        .block(
            source
                .get(offset..offset + script.len())
                .expect("original JavaScript fixture must retain exact UTF-8 script boundaries"),
            offset as u32,
        )
        .unwrap();
    let arena = Allocator::new();
    let original = AuthoredProgram::parse(&arena, block, SourceType::mjs());
    let context = OriginalJavaScriptContext::new(&original, block).unwrap();
    assert!(core::ptr::eq(context.original(), &original));
    assert!(core::ptr::eq(
        &context.original().parsed().program,
        &original.parsed().program
    ));
    assert_eq!(context.original().parsed().program.comments.len(), 1);
    assert_eq!(context.source().block.span(), block.span());
    assert!(core::ptr::eq(
        context.source().block.source(),
        block.source()
    ));
    let mut expected = [
        ("makeRef", "makeRef"),
        ("rows", "rows"),
        ("first", "first"),
        ("tail", "tail"),
        ("a", r"\u0061"),
        ("local", "local"),
        ("View", "View"),
    ]
    .into_iter();
    context.visit_bindings(|binding| {
        assert_eq!(
            Some((binding.name, binding.span.slice(&source))),
            expected.next()
        );
        assert!(block.contains_block_span(binding.span));
    });
    assert_eq!(expected.next(), None);
}

#[test]
fn equal_bytes_in_a_different_authored_root_cannot_supply_the_context() {
    let source = "<script setup>/** @type {never[]} */ const rows = [];</script>";
    let copied: vize_l0::String = source.into();
    let body = source.strip_prefix("<script setup>").unwrap();
    let body = body.strip_suffix("</script>").unwrap();
    let block = SourceRoot::new(source).unwrap().block(body, 14).unwrap();
    let copied_body = copied.strip_prefix("<script setup>").unwrap();
    let copied_body = copied_body.strip_suffix("</script>").unwrap();
    let foreign = SourceRoot::new(&copied)
        .unwrap()
        .block(copied_body, 14)
        .unwrap();
    assert_eq!(block, foreign);
    assert!(!core::ptr::eq(block.root_source(), foreign.root_source()));
    let arena = Allocator::new();
    let original = AuthoredProgram::parse(&arena, block, SourceType::mjs());
    assert_eq!(
        OriginalJavaScriptContext::new(&original, foreign).err(),
        Some(ScriptContextError::ForeignSource)
    );
    assert!(OriginalJavaScriptContext::new(&original, block).is_ok());
}

#[test]
fn requested_ts_jsx_script_and_unambiguous_grammars_do_not_become_js_modules() {
    let source = "export const rows = [];";
    let block = SourceRoot::new(source).unwrap().whole_block();
    let arena = Allocator::new();
    for (grammar, error) in [
        (SourceType::ts(), ScriptContextError::NonJavaScript),
        (SourceType::jsx(), ScriptContextError::Jsx),
        (SourceType::cjs(), ScriptContextError::NonModule),
        (SourceType::unambiguous(), ScriptContextError::NonModule),
    ] {
        let original = AuthoredProgram::parse(&arena, block, grammar);
        assert_eq!(
            OriginalJavaScriptContext::new(&original, block).err(),
            Some(error)
        );
    }
}

#[test]
fn a_terminated_parse_cannot_publish_its_earlier_binding() {
    let source = "const earlier = 1; const later = ;";
    let block = SourceRoot::new(source).unwrap().whole_block();
    let arena = Allocator::new();
    let original = AuthoredProgram::parse(&arena, block, SourceType::mjs());
    assert!(!original.parsed().diagnostics.is_empty());
    let count = original.parsed().diagnostics.len();
    assert!(original.parsed().panicked);
    assert_eq!(
        OriginalJavaScriptContext::new(&original, block).err(),
        Some(ScriptContextError::Panicked)
    );
    assert_eq!(original.parsed().diagnostics.len(), count);
    assert!(core::ptr::eq(original.block().source(), source));
}

#[test]
fn nonfatal_parser_diagnostics_cannot_publish_recovered_bindings() {
    let source = "const earlier = 1; const value = /x/uv;";
    let block = SourceRoot::new(source).unwrap().whole_block();
    let arena = Allocator::new();
    let original = AuthoredProgram::parse(&arena, block, SourceType::mjs());
    assert!(!original.parsed().panicked);
    assert!(!original.parsed().diagnostics.is_empty());
    assert_eq!(original.parsed().program.body.len(), 2);
    assert_eq!(
        OriginalJavaScriptContext::new(&original, block).err(),
        Some(ScriptContextError::Recovered)
    );
    assert_eq!(original.parsed().program.body.len(), 2);
}

#[test]
fn a_flow_reinterpretation_cannot_supply_plain_javascript_context() {
    let source = "/* @flow */ const value: string = 'value';";
    let block = SourceRoot::new(source).unwrap().whole_block();
    let arena = Allocator::new();
    let original = AuthoredProgram::parse(&arena, block, SourceType::mjs());
    assert!(original.parsed().is_flow_language);
    assert_eq!(
        OriginalJavaScriptContext::new(&original, block).err(),
        Some(ScriptContextError::Flow)
    );
    assert!(!original.parsed().diagnostics.is_empty());
}

#[test]
fn a_clean_empty_js_module_has_a_complete_empty_name_list() {
    let source = "/** @typedef {never[]} Rows */";
    let block = SourceRoot::new(source).unwrap().whole_block();
    let arena = Allocator::new();
    let original = AuthoredProgram::parse(&arena, block, SourceType::mjs());
    let context = OriginalJavaScriptContext::new(&original, block).unwrap();
    context.visit_bindings(|_| panic!("a JSDoc type does not declare a value"));
    assert_eq!(context.original().parsed().program.comments.len(), 1);
}
