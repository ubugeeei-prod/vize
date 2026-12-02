//! Arbitrary host JS owns returned VNode props; template loop/patch facts do not.
use std::{
    io::Write,
    process::{Command, Stdio},
};
use vize_l0::{Allocator, Box, Span, Vec, pass::NoObserver};
use vize_l1_to_l2::{
    Lowered,
    lower::LegacyCaps,
    pass::{TransformProfile, run_transform_with_profile},
};
use vize_l2::{
    artifact::{L2Template, L2TemplateParts, LoweringFeatures, OpFamily},
    expr::{ExprRef, JsExpr},
    op::{
        Attribute, BindOp, BindingOp, CalleeValue, ComponentCallee, ComponentOp, DynamicName,
        ElementOp, InterpolationOp, Namespace, Op, Region, RenderExprOp, RenderExprRegion,
    },
};
use vize_l4::targets::dom::artifact::{DomEmitOptions, emit_dom_with_options};

#[expect(
    clippy::expect_used,
    reason = "fixture strings own every asserted authored span"
)]
fn at(source: &str, text: &str) -> Span {
    let start = source.find(text).expect("authored fixture text") as u32;
    Span::new(start, start + text.len() as u32)
}
#[expect(
    clippy::unwrap_used,
    reason = "retained fixture expressions must be valid"
)]
fn expr<'a>(arena: &'a Allocator, source: &'a str, text: &'a str) -> ExprRef<'a> {
    ExprRef::Js(JsExpr::parse_in(arena, text, at(source, text)).unwrap())
}
fn bind<'a>(
    arena: &'a Allocator,
    source: &'a str,
    name: &'a str,
    value: &'a str,
    spelling: &str,
) -> BindingOp<'a> {
    BindingOp::Bind(Box::new_in(
        BindOp {
            name: Some(DynamicName::Static(name)),
            modifiers: Vec::new_in(&arena),
            value: Some(expr(arena, source, value)),
            span: at(source, spelling),
        },
        &arena,
    ))
}
#[expect(
    clippy::unwrap_used,
    reason = "canonical fixture ownership and node counts are assertions"
)]
fn lower<'a>(
    arena: &'a Allocator,
    source: &'a str,
    component: bool,
    static_ref: bool,
) -> Lowered<'a> {
    let whole = Span::new(0, source.len() as u32);
    let host = ExprRef::Js(JsExpr::parse_render_in(arena, source, whole).unwrap());
    let start = source.find('<').unwrap() as u32;
    let end = source.rfind('>').unwrap() as u32 + 1;
    let span = Span::new(start, end);
    let mut attributes = Vec::new_in(&arena);
    let mut bindings = Vec::new_in(&arena);
    if static_ref {
        attributes.push(Attribute {
            name: "ref",
            value: Some("picked"),
            span: at(source, "ref=\"picked\""),
        });
    } else if source.contains("state.id") {
        bindings.push(bind(arena, source, "id", "state.id", "id={state.id}"));
        bindings.push(bind(arena, source, "ref", "state.bind", "ref={state.bind}"));
    }
    let mut children = Region {
        ops: Vec::new_in(&arena),
    };
    if component {
        children.ops.push(Op::ChildValue(Box::new_in(
            InterpolationOp {
                expression: expr(arena, source, "state.slotText"),
                raw_html: false,
                span: at(source, "{state.slotText}"),
            },
            &arena,
        )));
    }
    let child = if component {
        Op::Component(Box::new_in(
            ComponentOp {
                callee: ComponentCallee::DirectValue(
                    Box::new_in(
                        CalleeValue {
                            expression: expr(arena, source, "Local"),
                            span: at(source, "Local"),
                        },
                        &arena,
                    ),
                    vize_l2::op::ComponentChildren::Slots,
                ),
                attributes,
                bindings,
                children,
                span,
            },
            &arena,
        ))
    } else {
        Op::Element(Box::new_in(
            ElementOp {
                tag: "li",
                namespace: Namespace::Html,
                attributes,
                bindings,
                children,
                span,
            },
            &arena,
        ))
    };
    let replacement = RenderExprRegion {
        span,
        region: Region {
            ops: Vec::from_iter_in([child], &arena),
        },
    };
    let root = Region {
        ops: Vec::from_iter_in(
            [Op::RenderExpr(Box::new_in(
                RenderExprOp {
                    expression: host,
                    regions: Vec::from_iter_in([replacement], &arena),
                    span: whole,
                },
                &arena,
            ))],
            &arena,
        ),
    };
    let mut parts = L2TemplateParts::new(source, root);
    parts.features = LoweringFeatures::EMPTY.observing(OpFamily::RenderExpr);
    if component {
        parts.features = parts.features.observing(OpFamily::SlotCarrier);
    }
    let artifact = L2Template::try_new(parts).unwrap();
    Lowered {
        allocator: arena,
        op_count: artifact.node_count(),
        artifact: artifact.into_parts(),
        diagnostics: Default::default(),
        consumed_expressions: Default::default(),
        caps: LegacyCaps::VUE3,
    }
}

#[test]
fn host_refs_and_mutated_props_match_frozen_pinned_babel_through_updates_and_disposal() {
    let mut inputs = std::vec![];
    for (id, source, component, static_ref) in [
        (
            "native-static-ref",
            "receive(<li ref=\"picked\"/>)",
            false,
            true,
        ),
        (
            "mutable-native-props",
            "receive(<li id={state.id} ref={state.bind}/>)",
            false,
            false,
        ),
        (
            "mutable-component-props",
            "receive(<Local id={state.id} ref={state.bind}>{state.slotText}</Local>)",
            true,
            false,
        ),
    ] {
        let arena = Allocator::default();
        let mut lowered = lower(&arena, source, component, static_ref);
        let facts = run_transform_with_profile(
            &mut lowered,
            &mut NoObserver,
            TransformProfile::DEFAULT
                .without_static_analysis()
                .without_complexity_analysis(),
        );
        let emitted = emit_dom_with_options(&lowered, &facts, &DomEmitOptions::DEFAULT).unwrap();
        inputs.push(serde_json::json!({"id": id, "source": source, "preamble": emitted.preamble.as_str(), "code": emitted.code.as_str()}));
    }
    let mut node = Command::new("node")
        .arg(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/tooling/support/jsx-render-expression-vnode-metadata.ts"
        ))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    node.stdin
        .take()
        .unwrap()
        .write_all(&serde_json::to_vec(&inputs).unwrap())
        .unwrap();
    let output = node.wait_with_output().unwrap();
    println!("{}", std::str::from_utf8(&output.stdout).unwrap());
    assert!(
        output.status.success(),
        "{}",
        std::str::from_utf8(&output.stderr).unwrap()
    );
}

#[test]
fn lazy_empty_props_keep_the_authored_scope_attribute() {
    let arena = Allocator::default();
    let source = "receive(<li/>)";
    let lowered = lower(&arena, source, false, false);
    let options = DomEmitOptions {
        scope_id: Some("data-v-host"),
        ..DomEmitOptions::DEFAULT
    };
    let emitted = emit_dom_with_options(&lowered, &Default::default(), &options).unwrap();
    super::execute(&format!(
        "const assert=require('node:assert/strict'); const calls=[]; const Vue={{createElementVNode(tag,props){{calls.push({{tag,props}});return {{tag,props}}}}}}; const receive=node=>node;\n{}\n{}\nrender({{}},[]); assert.deepEqual(calls,[{{tag:'li',props:{{'data-v-host':''}}}}]);",
        emitted.preamble, emitted.code,
    ));
}
