//! Whole original functions and object-property sequences remain observable.
#![expect(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "independent fixture spans and execution are asserted"
)]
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
        BindOp, BindingOp, CalleeValue, ComponentCallee, ComponentChildren, ComponentOp,
        DynamicName, InterpolationOp, Op, Region, RenderExprOp,
    },
};
use vize_l4::targets::dom::artifact::{
    DomEmitAliases, DomEmitMode, DomEmitOptions, emit_dom_recorded_with_imports,
    emit_dom_with_imports,
};

fn at(source: &str, text: &str) -> Span {
    let owner = source.find("<Local").unwrap();
    let start = (owner + source[owner..].find(text).expect("authored spelling")) as u32;
    Span::new(start, start + text.len() as u32)
}
fn expr<'a>(arena: &'a Allocator, source: &'a str, text: &'a str) -> ExprRef<'a> {
    ExprRef::Js(JsExpr::parse_in(arena, text, at(source, text)).unwrap())
}
fn lower<'a>(arena: &'a Allocator, source: &'a str, id: &str) -> Lowered<'a> {
    let (default, inline, text) = match id {
        "classic-default-function-retains-arguments-and-array-return" => (
            true,
            false,
            "function () { events.push(\"classic:arguments:\" + arguments.length); return [read(\"classic\")]; }",
        ),
        "sole-object-retains-default-getter" => (
            false,
            false,
            "{ get default() { events.push(\"object:get\"); return getSlotValue(\"function\"); } }",
        ),
        "inline-object-getter-overrides-unread-lazy-default" => (
            false,
            true,
            "{ get default() { events.push(\"forward:get\"); return getSlotValue(\"function\"); } }",
        ),
        _ => panic!("independent fixture id"),
    };
    let mut children = Vec::new_in(&arena);
    if inline {
        let text = "(events.push(\"default:child\"), read(\"child\"))";
        children.push(Op::ChildValue(Box::new_in(
            InterpolationOp {
                expression: expr(arena, source, text),
                raw_html: false,
                span: at(source, text),
            },
            &arena,
        )));
    }
    let payload = Box::new_in(
        RenderExprOp {
            expression: expr(arena, source, text),
            regions: Vec::new_in(&arena),
            span: at(source, text),
        },
        &arena,
    );
    children.push(if default {
        Op::DefaultSlotValue(payload)
    } else {
        Op::SlotObjectProperties(payload)
    });
    let start = source.find("<Local").unwrap();
    let end = source.find("</Local>").unwrap() + "</Local>".len();
    let component = ComponentOp {
        callee: ComponentCallee::DirectValue(
            Box::new_in(
                CalleeValue {
                    expression: expr(arena, source, "Local"),
                    span: at(source, "Local"),
                },
                &arena,
            ),
            ComponentChildren::Slots,
        ),
        attributes: Vec::new_in(&arena),
        bindings: Vec::from_iter_in(
            [BindingOp::Bind(Box::new_in(
                BindOp {
                    name: Some(DynamicName::Static("id")),
                    value: Some(expr(arena, source, "read(\"id\")")),
                    modifiers: Vec::new_in(&arena),
                    span: at(source, "id={read(\"id\")}"),
                },
                &arena,
            ))],
            &arena,
        ),
        children: Region { ops: children },
        span: Span::new(start as u32, end as u32),
    };
    let mut parts = L2TemplateParts::new(
        source,
        Region {
            ops: Vec::from_iter_in([Op::Component(Box::new_in(component, &arena))], &arena),
        },
    );
    parts.features = LoweringFeatures::EMPTY
        .observing(OpFamily::RenderExpr)
        .observing(OpFamily::SlotCarrier);
    if inline {
        parts.features = parts.features.observing(OpFamily::ChildValue);
    }
    let sealed = L2Template::try_new(parts).unwrap();
    assert_eq!(sealed.node_count(), 4 + u32::from(inline));
    Lowered {
        allocator: arena,
        op_count: sealed.node_count(),
        artifact: sealed.into_parts(),
        diagnostics: Default::default(),
        consumed_expressions: Default::default(),
        caps: LegacyCaps::VUE3,
    }
}
#[test]
fn retained_slot_values_match_full_original_development_and_production_observations() {
    let frozen: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../tests/_fixtures/differential/jsx/retained-slot-values-reference-20261203.json"
    ))
    .unwrap();
    assert_eq!(frozen["cases"].as_array().unwrap().len(), 3);
    let mut packets = std::vec::Vec::new();
    for case in frozen["cases"].as_array().unwrap() {
        let arena = Allocator::default();
        let source = case["source"].as_str().unwrap();
        let mut lowered = lower(&arena, source, case["id"].as_str().unwrap());
        let Op::Component(component) = &lowered.artifact.root.ops[0] else {
            panic!("component");
        };
        let span = component.span;
        let facts = run_transform_with_profile(
            &mut lowered,
            &mut NoObserver,
            TransformProfile::DEFAULT
                .without_static_analysis()
                .without_complexity_analysis(),
        );
        let options = DomEmitOptions {
            mode: DomEmitMode::Module,
            prefix_identifiers: false,
            hoist_static: false,
            ..DomEmitOptions::DEFAULT
        };
        let plain =
            emit_dom_with_imports(&lowered, &facts, &options, DomEmitAliases::default()).unwrap();
        let recorded =
            emit_dom_recorded_with_imports(&lowered, &facts, &options, DomEmitAliases::default())
                .unwrap();
        assert_eq!(plain, recorded.emit);
        assert_eq!(
            plain
                .imports
                .iter()
                .map(|import| (import.export, import.alias.as_str()))
                .collect::<std::vec::Vec<_>>(),
            [("createVNode", "_createVNode")]
        );
        for (mapped, emit) in [(false, plain), (true, recorded.emit)] {
            let expression =
                &emit.code[emit.sections.return_expr_start..emit.sections.return_expr_end];
            let code = format!(
                "{}{}{}{}",
                emit.preamble,
                &source[..span.start as usize],
                expression,
                &source[span.end as usize..]
            );
            packets.push(serde_json::json!({"id":case["id"],"mapped":mapped,"code":code}));
        }
    }
    let mut node = Command::new("node")
        .arg(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/tooling/support/l4-retained-slot-values.ts"
        ))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    node.stdin
        .take()
        .unwrap()
        .write_all(&serde_json::to_vec(&packets).unwrap())
        .unwrap();
    let output = node.wait_with_output().unwrap();
    assert!(
        output.status.success(),
        "{}\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
}
