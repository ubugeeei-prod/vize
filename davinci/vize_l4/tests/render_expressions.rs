//! The neutral DOM writer substitutes lazy roots without rewriting the host.
#![expect(
    clippy::disallowed_macros,
    reason = "complete emitted JavaScript fixture"
)]
use std::{
    io::Write,
    process::{Command, Stdio},
};
use vize_l0::{Allocator, Span, Vec};
use vize_l1_to_l2::{Lowered, lower::LegacyCaps};
use vize_l2::{
    artifact::Builder,
    expr::{ExprRef, JsExpr},
    op::Namespace,
};
use vize_l4::targets::dom::artifact::{
    DomEmitOptions, UnsupportedReason, emit_dom_recorded_with_options, emit_dom_with_options,
};

#[expect(
    clippy::unwrap_used,
    reason = "checked fixture construction must fail the test on an invalid owner"
)]
fn lower<'a>(arena: &'a Allocator, source: &'a str, roots: &[(&'a str, &'a str)]) -> Lowered<'a> {
    let whole = Span::new(0, source.len() as u32);
    let host = ExprRef::Js(JsExpr::parse_render_in(arena, source, whole).unwrap());
    let mut builder = Builder::new(arena, source).unwrap();
    builder
        .region()
        .render_expr(host, whole, |regions, _| {
            for &(markup, tag) in roots {
                let start = source.find(markup).unwrap() as u32;
                let at = Span::new(start, start + markup.len() as u32);
                regions
                    .region(at, |children, _| {
                        children
                            .element(tag, Namespace::Html, Vec::new_in(&arena), at, |_, _| {})
                            .unwrap();
                    })
                    .unwrap();
            }
        })
        .unwrap();
    let artifact = builder.finish().unwrap();
    let op_count = artifact.node_count();
    Lowered {
        allocator: arena,
        artifact: artifact.into_parts(),
        op_count,
        diagnostics: std::vec![],
        consumed_expressions: std::vec![],
        caps: LegacyCaps::VUE3,
    }
}

#[expect(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Node execution and piped fixture transport are required assertions"
)]
fn execute(script: &str) {
    let mut child = Command::new("node")
        .arg("--input-type=commonjs")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("Node is required for emitted JavaScript execution");
    child
        .stdin
        .take()
        .unwrap()
        .write_all(script.as_bytes())
        .unwrap();
    let output = child.wait_with_output().unwrap();
    assert!(
        output.status.success(),
        "{}\n{script}",
        std::str::from_utf8(&output.stderr).unwrap_or("non-UTF8 stderr")
    );
}

#[test]
fn preserves_callback_body_receiver_third_parameter_return_order_and_per_call_vnodes() {
    let arena = Allocator::default();
    let source = "rows.map(function(x,index,all){record(this.tag,x,index,all === rows); if(x<0)return null; return x ? <i/> : <b/>; }, receiver)";
    let lowered = lower(&arena, source, &[("<i/>", "i"), ("<b/>", "b")]);
    let options = DomEmitOptions {
        hoist_static: true,
        cache_handlers: true,
        ..DomEmitOptions::DEFAULT
    };
    let emitted = emit_dom_with_options(&lowered, &Default::default(), &options).unwrap();
    let recorded = emit_dom_recorded_with_options(&lowered, &Default::default(), &options).unwrap();
    assert_eq!(recorded.emit, emitted);
    assert!(!recorded.links.is_empty());
    for link in &recorded.links {
        assert!(
            source
                .get(link.authored.start as usize..link.authored.end as usize)
                .is_some()
        );
        assert!(
            emitted
                .code
                .get(link.generated.start as usize..link.generated.end as usize)
                .is_some()
        );
    }
    let head = source.find("<i/>").unwrap() as u32;
    assert!(
        recorded
            .links
            .iter()
            .any(|link| link.authored == Span::new(0, head))
    );
    assert!(!emitted.code.contains("_hoisted_"));
    assert!(!emitted.code.contains("_cache["));
    assert!(!emitted.code.contains("openBlock("));
    execute(&format!(
        r#"
const assert = require('node:assert/strict');
const events = [];
const rows = [1,-1,0], receiver = {{tag:'receiver'}};
function record(...args) {{ events.push(args); }}
const Vue = {{createElementVNode(tag) {{ events.push(['vnode', tag]); return {{tag}}; }} }};
{}
{}
const first = render({{}}, []);
assert.deepEqual(first, [{{tag:'i'}}, null, {{tag:'b'}}]);
assert.deepEqual(events, [['receiver',1,0,true], ['vnode','i'], ['receiver',-1,1,true], ['receiver',0,2,true], ['vnode','b']]);
const second = render({{}}, []);
assert.notEqual(first[0], second[0]);
assert.equal(events.length, 10);
"#,
        emitted.preamble, emitted.code
    ));
}

#[test]
fn host_short_circuit_does_not_invoke_an_unselected_region() {
    let arena = Allocator::default();
    let lowered = lower(&arena, "false && (() => <i/>)()", &[("<i/>", "i")]);
    let emitted =
        emit_dom_with_options(&lowered, &Default::default(), &DomEmitOptions::DEFAULT).unwrap();
    execute(&format!(
        "const Vue={{createElementVNode(){{throw Error('eager region')}}}};\n{}\n{}\nif(render({{}},[]) !== false) throw Error('host result');",
        emitted.preamble, emitted.code
    ));
}

#[test]
fn retained_typescript_and_prefix_requests_are_typed_refusals() {
    for source in [
        "rows.map((x: number) => <i/>)",
        "rows.map(<T,>() => <i/>)",
        "rows.map(x => (x!, <i/>))",
        "rows.map(x => { class C { declare field; } return <i/>; })",
        "rows.map(x => { const n = x as number; return <i/>; })",
    ] {
        let arena = Allocator::default();
        let lowered = lower(&arena, source, &[("<i/>", "i")]);
        let error = emit_dom_with_options(&lowered, &Default::default(), &DomEmitOptions::DEFAULT)
            .unwrap_err();
        assert_eq!(
            error.reason().unwrap(),
            UnsupportedReason::RenderExpressionTypeScript,
            "{source}"
        );
    }
    let arena = Allocator::default();
    let lowered = lower(&arena, "rows.map(x => <i/>)", &[("<i/>", "i")]);
    let options = DomEmitOptions {
        prefix_identifiers: true,
        ..DomEmitOptions::DEFAULT
    };
    let error = emit_dom_with_options(&lowered, &Default::default(), &options).unwrap_err();
    assert_eq!(
        error.reason().unwrap(),
        UnsupportedReason::RenderExpressionPrefix
    );
}

#[test]
fn checker_projection_keeps_callback_declarations_and_checks_in_their_lexical_scope() {
    use oxc_parser::Parser;
    use oxc_span::SourceType;
    use vize_l2::component::{ComponentDef, Exec, RenderScope};
    use vize_l4::targets::ts::project_jsx_module;
    let arena = &Allocator::default();
    let source = "declare const rows: number[]; const view = <main>{rows.map((x: number) => { const y = x + 1; return <i title={y}/>; })}</main>;";
    let main_start = source.find("<main>").unwrap() as u32;
    let main_end = source.find("</main>").unwrap() as u32 + 7;
    let host_start = main_start + 7;
    let host_end = main_end - 8;
    let host_span = Span::new(host_start, host_end);
    let host = source.get(host_start as usize..host_end as usize).unwrap();
    let expression = ExprRef::Js(JsExpr::parse_render_in(arena, host, host_span).unwrap());
    let nested_start = source.find("<i title").unwrap() as u32;
    let nested_end = nested_start + "<i title={y}/>".len() as u32;
    let title_start = nested_start + 3;
    let y_span = Span::new(title_start + 7, title_start + 8);
    let y = ExprRef::Js(JsExpr::parse_in(arena, "y", y_span).unwrap());
    let mut builder = Builder::new(arena, source).unwrap();
    builder
        .element(
            "main",
            Namespace::Html,
            Vec::new_in(&arena),
            Span::new(main_start, main_end),
            |children, _| {
                children
                    .render_expr(expression, host_span, |regions, _| {
                        regions
                            .region(Span::new(nested_start, nested_end), |children, _| {
                                children
                                    .element(
                                        "i",
                                        Namespace::Html,
                                        Vec::new_in(&arena),
                                        Span::new(nested_start, nested_end),
                                        |bindings, _| {
                                            bindings
                                                .bind(
                                                    "title",
                                                    Span::new(title_start, title_start + 5),
                                                    y,
                                                    Span::new(title_start, title_start + 9),
                                                )
                                                .unwrap();
                                        },
                                    )
                                    .unwrap();
                            })
                            .unwrap();
                    })
                    .unwrap();
            },
        )
        .unwrap();
    let artifact = builder.finish().unwrap();
    let root = ComponentDef {
        name: None,
        exec: Exec::ReRender,
        scope: RenderScope::Lexical,
        span: Span::new(main_start, main_end),
        op_count: artifact.node_count(),
        body: artifact.into_parts(),
    };
    let program = Parser::new(arena, source, SourceType::tsx()).parse();
    assert!(program.diagnostics.is_empty());
    let projected = project_jsx_module(&program.program, &[root]).unwrap();
    let text = projected.document().as_str();
    assert!(text.contains("rows.map((x: number) => { const y = x + 1; return ([__vizeNativeElementProp<\"i\", \"title\">((y))] as unknown as import(\"vue\").VNode); })"), "{text}");
    let projected_program = Parser::new(arena, text, SourceType::ts()).parse();
    assert!(
        projected_program.diagnostics.is_empty(),
        "{:?}",
        projected_program.diagnostics
    );
    assert!(
        projected
            .document()
            .links()
            .iter()
            .any(|link| link.authored == y_span)
    );
}

#[test]
fn fragment_root_arity_stays_observable_to_a_custom_callback_receiver() {
    for (source, markup, tags) in [
        ("receiver.map(x => <></>)", "<></>", &[][..]),
        ("receiver.map(x => <><i/></>)", "<><i/></>", &["i"][..]),
        (
            "receiver.map(x => <><i/><b/></>)",
            "<><i/><b/></>",
            &["i", "b"][..],
        ),
    ] {
        let arena = &Allocator::default();
        let whole = Span::new(0, source.len() as u32);
        let host = ExprRef::Js(JsExpr::parse_render_in(arena, source, whole).unwrap());
        let start = source.find(markup).unwrap() as u32;
        let at = Span::new(start, start + markup.len() as u32);
        let mut builder = Builder::new(arena, source).unwrap();
        builder
            .region()
            .render_expr(host, whole, |regions, _| {
                regions
                    .region(at, |children, _| {
                        for &tag in tags {
                            let text = format!("<{tag}/>");
                            let start = source.find(&text).unwrap() as u32;
                            children
                                .element(
                                    tag,
                                    Namespace::Html,
                                    Vec::new_in(&arena),
                                    Span::new(start, start + text.len() as u32),
                                    |_, _| {},
                                )
                                .unwrap();
                        }
                    })
                    .unwrap();
            })
            .unwrap();
        let artifact = builder.finish().unwrap();
        let lowered = Lowered {
            allocator: arena,
            op_count: artifact.node_count(),
            artifact: artifact.into_parts(),
            diagnostics: std::vec![],
            consumed_expressions: std::vec![],
            caps: LegacyCaps::VUE3,
        };
        let emitted =
            emit_dom_with_options(&lowered, &Default::default(), &DomEmitOptions::DEFAULT).unwrap();
        execute(&format!(
            r#"
const assert = require('node:assert/strict');
const Vue = {{Fragment: Symbol('Fragment'), createVNode(type, props, children) {{return {{type, children}}}}, createElementVNode(tag) {{return {{tag}}}}}};
const receiver = {{map(callback) {{const node = callback('kept'); assert.equal(node.type, Vue.Fragment); if ({} === 0) assert.equal(node.children, null); else assert.equal(node.children.length, {}); return [node]; }}}};
{}
{}
const first = render({{}}, []), second = render({{}}, []);
assert.notEqual(first[0], second[0]);
if ({} === 0) {{
  assert.throws(() => first[0].children.length, TypeError);
}} else {{
  assert.notEqual(first[0].children, second[0].children);
  assert.deepEqual(first[0].children.map(child => child.tag), {});
}}
"#,
            tags.len(),
            tags.len(),
            emitted.preamble,
            emitted.code,
            tags.len(),
            serde_json::to_string(tags).unwrap()
        ));
    }
}

#[path = "render_expressions/child_shape.rs"]
mod child_shape;
