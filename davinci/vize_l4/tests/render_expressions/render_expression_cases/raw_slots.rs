//! Host-owned implicit slots retain ordinary function and object behavior.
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
        BindOp, BindingOp, CalleeValue, ComponentCallee, ComponentOp, DynamicName, ElementOp,
        InterpolationOp, Namespace, Op, Region, RenderExprOp, RenderExprRegion, SlotsObjectOp,
        TextOp,
    },
};
use vize_l4::targets::dom::artifact::{
    DomEmitOptions, emit_dom_recorded_with_options, emit_dom_with_options,
};

#[expect(
    clippy::unwrap_used,
    reason = "every fixture spelling and retained expression is asserted"
)]
fn at(source: &str, text: &str, last: bool) -> Span {
    let offset = if last {
        source.rfind(text)
    } else {
        source.find(text)
    }
    .unwrap() as u32;
    Span::new(offset, offset + text.len() as u32)
}
#[expect(
    clippy::unwrap_used,
    reason = "only fixture-authored complete expressions enter these parts"
)]
fn expression<'a>(arena: &'a Allocator, source: &'a str, text: &'a str, last: bool) -> ExprRef<'a> {
    ExprRef::Js(JsExpr::parse_in(arena, text, at(source, text, last)).unwrap())
}
fn value<'a>(arena: &'a Allocator, source: &'a str, last: bool) -> Op<'a> {
    Op::ChildValue(Box::new_in(
        InterpolationOp {
            expression: expression(arena, source, "state.slotText", last),
            raw_html: false,
            span: at(source, "{state.slotText}", last),
        },
        &arena,
    ))
}
#[expect(
    clippy::unwrap_used,
    reason = "canonical parts validate the exact source and owned lazy roots"
)]
fn lower<'a>(arena: &'a Allocator, source: &'a str, mode: usize) -> Lowered<'a> {
    let whole = Span::new(0, source.len() as u32);
    let host = ExprRef::Js(JsExpr::parse_render_in(arena, source, whole).unwrap());
    let owner = Span::new(
        source.find('<').unwrap() as u32,
        source.rfind('>').unwrap() as u32 + 1,
    );
    let mut bindings = Vec::new_in(&arena);
    bindings.push(BindingOp::Bind(Box::new_in(
        BindOp {
            name: Some(DynamicName::Static("id")),
            modifiers: Vec::new_in(&arena),
            value: Some(expression(arena, source, "state.id", false)),
            span: at(source, "id={state.id}", false),
        },
        &arena,
    )));
    if mode != 0 {
        bindings.push(BindingOp::SlotsObject(Box::new_in(
            SlotsObjectOp {
                value: expression(arena, source, "getSlots()", false),
                span: at(source, "getSlots()", false),
            },
            &arena,
        )));
    }
    let mut children = Region {
        ops: Vec::new_in(&arena),
    };
    if mode == 0 {
        children.ops.push(Op::Text(Box::new_in(
            TextOp {
                content: "prefix:",
                span: at(source, "prefix:", false),
            },
            &arena,
        )));
        children.ops.push(value(arena, source, false));
        children.ops.push(Op::Element(Box::new_in(
            ElementOp {
                tag: "i",
                namespace: Namespace::Html,
                attributes: Vec::new_in(&arena),
                bindings: Vec::new_in(&arena),
                children: Region {
                    ops: Vec::from_iter_in([value(arena, source, true)], &arena),
                },
                span: Span::new(
                    at(source, "<i>", false).start,
                    at(source, "</i>", false).end,
                ),
            },
            &arena,
        )));
    } else if mode == 2 {
        children.ops.push(value(arena, source, false));
    }
    let component = Op::Component(Box::new_in(
        ComponentOp {
            callee: ComponentCallee::DirectValue(
                Box::new_in(
                    CalleeValue {
                        expression: expression(arena, source, "Local", false),
                        span: at(source, "Local", false),
                    },
                    &arena,
                ),
                vize_l2::op::ComponentChildren::Slots,
            ),
            attributes: Vec::new_in(&arena),
            bindings,
            children,
            span: owner,
        },
        &arena,
    ));
    let root = Region {
        ops: Vec::from_iter_in(
            [Op::RenderExpr(Box::new_in(
                RenderExprOp {
                    expression: host,
                    regions: Vec::from_iter_in(
                        [RenderExprRegion {
                            span: owner,
                            region: Region {
                                ops: Vec::from_iter_in([component], &arena),
                            },
                        }],
                        &arena,
                    ),
                    span: whole,
                },
                &arena,
            ))],
            &arena,
        ),
    };
    let mut parts = L2TemplateParts::new(source, root);
    parts.features = LoweringFeatures::EMPTY
        .observing(OpFamily::RenderExpr)
        .observing(OpFamily::SlotCarrier);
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
fn raw_slot_functions_and_spreads_match_the_additive_frozen_babel_observer() {
    let mut inputs = std::vec![];
    for (mode, id, source) in [
        (
            0,
            "implicit-default",
            "receive(<Local id={state.id}>prefix:{state.slotText}<i>{state.slotText}</i></Local>)",
        ),
        (
            1,
            "spread-only",
            "receive(<Local id={state.id} v-slots={getSlots()}/>)",
        ),
        (
            2,
            "spread-overrides-default",
            "receive(<Local id={state.id} v-slots={getSlots()}>{state.slotText}</Local>)",
        ),
    ] {
        let arena = Allocator::default();
        let mut lowered = lower(&arena, source, mode);
        let facts = run_transform_with_profile(
            &mut lowered,
            &mut NoObserver,
            TransformProfile::DEFAULT
                .without_static_analysis()
                .without_complexity_analysis(),
        );
        let options = DomEmitOptions::DEFAULT;
        let plain = emit_dom_with_options(&lowered, &facts, &options).unwrap();
        let recorded = emit_dom_recorded_with_options(&lowered, &facts, &options).unwrap();
        assert_eq!(recorded.emit, plain);
        assert!(!recorded.links.is_empty());
        for emitted in [plain, recorded.emit] {
            inputs.push(serde_json::json!({ "id": id, "source": source, "preamble": emitted.preamble.as_str(), "code": emitted.code.as_str() }));
        }
    }
    let mut node = Command::new("node")
        .arg(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/tooling/support/jsx-render-expression-raw-slots.ts"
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
    let result = node.wait_with_output().unwrap();
    println!("{}", std::str::from_utf8(&result.stdout).unwrap());
    assert!(
        result.status.success(),
        "{}",
        std::str::from_utf8(&result.stderr).unwrap()
    );
}
