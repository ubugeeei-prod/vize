//! Actual compiler handoff retains parent-loop state and original call links.
#![expect(
    clippy::expect_used,
    clippy::disallowed_macros,
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "integration assertions inspect complete generated modules and decoded maps"
)]

use oxc_ast::ast::{CallExpression, Expression, ObjectPropertyKind};
use oxc_ast_visit::{Visit, walk};
use oxc_sourcemap::SourceMap;
use vize_atelier_jsx::{JsxCompileConfig, JsxLang, compile_jsx, parse_module};
use vize_l0::Allocator;

#[derive(Default)]
struct InputReferences(Vec<bool>);

impl<'a> Visit<'a> for InputReferences {
    fn visit_call_expression(&mut self, call: &CallExpression<'a>) {
        if let Expression::Identifier(callee) = &call.callee
            && matches!(
                callee.name.as_str(),
                "_createElementVNode" | "_createElementBlock"
            )
            && let Some(Expression::StringLiteral(tag)) = call
                .arguments
                .first()
                .and_then(|argument| argument.as_expression())
            && tag.value == "input"
            && let Some(Expression::ObjectExpression(props)) = call
                .arguments
                .get(1)
                .and_then(|argument| argument.as_expression())
        {
            let ref_for = props.properties.iter().any(|property| {
                let ObjectPropertyKind::ObjectProperty(property) = property else {
                    return false;
                };
                property.key.static_name().as_deref() == Some("ref_for")
                    && matches!(&property.value, Expression::BooleanLiteral(value) if value.value)
            });
            self.0.push(ref_for);
        }
        walk::walk_call_expression(self, call);
    }
}

#[test]
fn retained_inner_callback_preserves_the_actual_outer_loop_reference_policy() {
    for (source, expected) in [
        (
            "const App = () => <main>{groups.map(group => <section>{group.items.map(function owned(value) { return <input ref={group.ref} title={arguments.length}/>; })}</section>)}</main>;",
            true,
        ),
        (
            "const App = () => <main>{items.map(function owned(value) { return <input ref={group.ref} title={arguments.length}/>; })}</main>;",
            false,
        ),
    ] {
        let allocator = Allocator::new();
        let output = compile_jsx(
            &allocator,
            source,
            JsxLang::Jsx,
            &JsxCompileConfig::default(),
        );
        assert!(output.diagnostics.is_empty(), "{:?}", output.diagnostics);
        let code = output.module_code();
        let parsed = parse_module(allocator.as_oxc(), &code, JsxLang::Jsx);
        assert!(!parsed.has_errors(), "{:?}\n{code}", parsed.diagnostics);
        let mut inputs = InputReferences::default();
        inputs.visit_program(&parsed.program);
        assert_eq!(inputs.0, [expected], "{code}");
    }
}

fn position(source: &str, offset: usize) -> (u32, u32) {
    let before = source.get(..offset).expect("UTF-8 boundary");
    (
        before.bytes().filter(|byte| *byte == b'\n').count() as u32,
        before
            .rsplit('\n')
            .next()
            .expect("line")
            .encode_utf16()
            .count() as u32,
    )
}

#[test]
fn actual_callback_prefix_and_suffix_keep_every_original_module_map_link() {
    let source = "// 日本語 😀\nconst App = () => <ul>{items.map(function owned(value) {\n return <li title={arguments.length}>{value}</li>;\n})}</ul>;";
    let allocator = Allocator::new();
    let mut config = JsxCompileConfig::default();
    let plain = compile_jsx(&allocator, source, JsxLang::Jsx, &config);
    assert!(plain.diagnostics.is_empty(), "{:?}", plain.diagnostics);
    config.vdom.source_map = true;
    let mapped = compile_jsx(&allocator, source, JsxLang::Jsx, &config);
    assert!(mapped.diagnostics.is_empty(), "{:?}", mapped.diagnostics);
    let code = mapped.module_code();
    assert_eq!(plain.module_code(), code);
    let map = SourceMap::from_json_string(mapped.source_map().expect("module map"))
        .expect("valid complete map");
    assert_eq!(
        map.get_source_contents().collect::<Vec<_>>(),
        [Some(source)]
    );
    let tokens: Vec<_> = map
        .get_source_view_tokens()
        .map(|token| {
            (
                (token.get_dst_line(), token.get_dst_col()),
                (token.get_src_line(), token.get_src_col()),
            )
        })
        .collect();
    let prefix = "items.map(function owned(value) {\n return ";
    let suffix = ";\n})";
    for chunk in [prefix, suffix] {
        let original = source.find(chunk).expect("original call chunk");
        let generated = code.find(chunk).expect("unchanged original call chunk");
        let start = position(source, original);
        let end = position(source, original + chunk.len());
        let actual: Vec<_> = tokens
            .iter()
            .copied()
            .filter(|token| token.1 >= start && token.1 < end)
            .collect();
        let expected: Vec<_> = chunk
            .char_indices()
            .map(|(offset, _)| {
                (
                    position(&code, generated + offset),
                    position(source, original + offset),
                )
            })
            .collect();
        assert_eq!(actual, expected, "complete authored chunk map: {chunk:?}");
    }
}
