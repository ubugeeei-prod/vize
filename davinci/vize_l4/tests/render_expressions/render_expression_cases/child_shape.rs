//! The actual pinned Babel/Vue runtime owns observable VNode child shape.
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
use vize_l4::targets::dom::artifact::{DomEmitOptions, emit_dom_with_options};

#[test]
fn returned_element_children_match_pinned_babel_before_renderer_normalization() {
    let mut failures = 0;
    for (mode, source) in [
        (0, "receiver.map(item => <li>prefix:{item.name}:tail</li>)"),
        (1, "receiver.map(item => <li>text</li>)"),
        (2, "receiver.map(item => <li>a{/* retained */}b</li>)"),
        (3, "receiver.map(item => <></>)"),
        (4, "receiver.map(item => <><i/></>)"),
        (5, "receiver.map(item => <><i/><b/></>)"),
    ] {
        let arena = &Allocator::default();
        let whole = Span::new(0, source.len() as u32);
        let host = ExprRef::Js(JsExpr::parse_render_in(arena, source, whole).unwrap());
        let (opening, closing) = if mode < 3 {
            ("<li>", "</li>")
        } else {
            ("<>", "</>")
        };
        let start = source.find(opening).unwrap() as u32;
        let end = source.find(closing).unwrap() as u32 + closing.len() as u32;
        let expression_start = source.find("item.name").map_or(start + 4, |at| at as u32);
        let expression_span = Span::new(expression_start, expression_start + 9);
        let child = (mode == 0)
            .then(|| ExprRef::Js(JsExpr::parse_in(arena, "item.name", expression_span).unwrap()));
        let mut builder = Builder::new(arena, source).unwrap();
        builder
            .region()
            .render_expr(host, whole, |regions, _| {
                regions
                    .region(Span::new(start, end), |children, _| {
                        if mode >= 3 {
                            for tag in ["i", "b"].into_iter().take(mode - 3) {
                                let markup = format!("<{tag}/>");
                                let at = source.find(&markup).unwrap() as u32;
                                children
                                    .element(
                                        tag,
                                        Namespace::Html,
                                        Vec::new_in(&arena),
                                        Span::new(at, at + markup.len() as u32),
                                        |_, _| {},
                                    )
                                    .unwrap();
                            }
                            return;
                        }
                        children
                            .element(
                                "li",
                                Namespace::Html,
                                Vec::new_in(&arena),
                                Span::new(start, end),
                                |children, _| match mode {
                                    0 => {
                                        children
                                            .text("prefix:", Span::new(start + 4, start + 11))
                                            .unwrap();
                                        children
                                            .child_value(child.unwrap(), expression_span)
                                            .unwrap();
                                        children
                                            .text(
                                                ":tail",
                                                Span::new(expression_span.end + 1, end - 5),
                                            )
                                            .unwrap();
                                    }
                                    1 => {
                                        children
                                            .text("text", Span::new(start + 4, end - 5))
                                            .unwrap();
                                    }
                                    _ => {
                                        children
                                            .text("a", Span::new(start + 4, start + 5))
                                            .unwrap();
                                        children.text("b", Span::new(end - 6, end - 5)).unwrap();
                                    }
                                },
                            )
                            .unwrap();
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
        let mut node = Command::new("node")
            .arg(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/tooling/support/jsx-render-expression-child-shape.ts"
            ))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        let input = serde_json::json!({"source": source, "preamble": emitted.preamble.as_str(), "code": emitted.code.as_str()});
        node.stdin
            .take()
            .unwrap()
            .write_all(&serde_json::to_vec(&input).unwrap())
            .unwrap();
        let result = node.wait_with_output().unwrap();
        println!("{}", std::str::from_utf8(&result.stdout).unwrap());
        if !result.status.success() {
            failures += 1;
            println!("{}", std::str::from_utf8(&result.stderr).unwrap());
        }
    }
    assert_eq!(
        failures, 0,
        "every returned VNode must match the independent reference"
    );
}

#[test]
fn retained_line_comment_contract_preserves_its_required_terminator() {
    let arena = vize_l0::Allocator::default();
    let refused = "receiver.map(x => <i/>) // no terminator";
    assert!(JsExpr::parse_render_in(&arena, refused, Span::new(0, refused.len() as u32)).is_err());
    let source = "receiver.map(x => <i/>) // retained\n";
    let lowered = super::lower(&arena, source, &[("<i/>", "i")]);
    let emitted =
        emit_dom_with_options(&lowered, &Default::default(), &DomEmitOptions::DEFAULT).unwrap();
    assert_eq!(
        emitted.code.as_str(),
        concat!(
            "function render(_ctx, _cache, $props, $setup, $data, $options) {\n",
            "  return (receiver.map(x => ((_createElementVNode(\"i\")))) // retained\n)\n}",
        )
    );
    super::execute(&format!(
        "const Vue={{createElementVNode(){{return {{type:'i'}}}}}};const receiver={{map(fn){{return [fn()]}}}};\n{}\n{}\nif(render({{}},[])[0].type !== 'i')throw Error('trivia changed host');",
        emitted.preamble, emitted.code
    ));
}
