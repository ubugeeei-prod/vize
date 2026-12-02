//! Explicit neutral slot uses retain the original Babel runtime observations.
#![expect(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "fixture spans and execution are asserted"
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
        DynamicName, InterpolationOp, Op, Region,
    },
};
use vize_l4::targets::dom::artifact::{
    DomEmit, DomEmitAliases, DomEmitMode, DomEmitOptions, DomEmitSections, DomRuntimeSource,
    RuntimeHelpers, SlotProbeAliases, emit_dom_recorded_with_imports, emit_dom_with_imports,
    emit_dom_with_options,
};

fn at(source: &str, text: &str) -> Span {
    let owner = source.find("<Local").unwrap();
    let start = (owner + source[owner..].find(text).expect("fixture spelling")) as u32;
    Span::new(start, start + text.len() as u32)
}
fn expr<'a>(arena: &'a Allocator, source: &'a str, text: &'a str) -> ExprRef<'a> {
    ExprRef::Js(JsExpr::parse_in(arena, text, at(source, text)).unwrap())
}
fn lower<'a>(arena: &'a Allocator, source: &'a str, id: &str) -> Lowered<'a> {
    let start = source.find("<Local").unwrap();
    let end = source.find("</Local>").unwrap() + "</Local>".len();
    let (usage, text) = match id {
        "call-expression-function-slots" => (2, "getSlotValue(\"function\")"),
        "call-expression-object-slots" => (2, "getSlotValue(\"object\")"),
        "identifier-function-slots"
        | "identifier-object-slots"
        | "identifier-default-retains-later-binding-read" => (1, "slotValue"),
        "sequence-expression-lazy-default" => {
            (0, "(events.push(\"child:sequence\"), read(\"child\"))")
        }
        "member-expression-lazy-default" => (0, "slotSource.value"),
        _ => panic!("fixed independent fixture"),
    };
    let payload = Box::new_in(
        InterpolationOp {
            expression: expr(arena, source, text),
            raw_html: false,
            span: at(source, text),
        },
        &arena,
    );
    let child = match usage {
        0 => Op::ChildValue(payload),
        1 => Op::SlotProbeLate(payload),
        2 => Op::SlotProbeOnce(payload),
        _ => unreachable!(),
    };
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
        children: Region {
            ops: Vec::from_iter_in([child], &arena),
        },
        span: Span::new(start as u32, end as u32),
    };
    let mut parts = L2TemplateParts::new(
        source,
        Region {
            ops: Vec::from_iter_in([Op::Component(Box::new_in(component, &arena))], &arena),
        },
    );
    parts.features = LoweringFeatures::EMPTY
        .observing(OpFamily::ChildValue)
        .observing(OpFamily::SlotCarrier);
    let sealed = L2Template::try_new(parts).unwrap();
    assert_eq!(sealed.node_count(), 4);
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
fn late_and_once_slot_uses_preserve_full_development_and_production_traces() {
    let frozen: serde_json::Value = serde_json::from_str(include_str!("../../../../tests/_fixtures/differential/jsx/component-child-policy-reference-20261203.json")).unwrap();
    assert_eq!(frozen["cases"].as_array().unwrap().len(), 7);
    let mut packets = std::vec::Vec::new();
    for case in frozen["cases"].as_array().unwrap() {
        for mapped in [false, true] {
            let arena = Allocator::default();
            let source = case["source"].as_str().unwrap();
            let mut lowered = lower(&arena, source, case["id"].as_str().unwrap());
            let Op::Component(component) = &lowered.artifact.root.ops[0] else {
                panic!("component");
            };
            let span = component.span;
            let probe = matches!(
                &component.children.ops[0],
                Op::SlotProbeLate(_) | Op::SlotProbeOnce(_)
            );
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
            let aliases = DomEmitAliases {
                helpers: &[],
                slot_probe: Some(SlotProbeAliases {
                    is_slot: "_safeIsSlot",
                    is_vnode: "_safeIsVNode",
                }),
            };
            let plain = emit_dom_with_imports(&lowered, &facts, &options, aliases).unwrap();
            let recorded =
                emit_dom_recorded_with_imports(&lowered, &facts, &options, aliases).unwrap();
            assert_eq!(plain, recorded.emit);
            assert_eq!(plain.runtime, DomRuntimeSource::Module("vue".into()));
            let imports: std::vec::Vec<_> = plain
                .imports
                .iter()
                .map(|import| (import.export, import.alias.as_str()))
                .collect();
            let expected = if probe {
                std::vec![("createVNode", "_createVNode"), ("isVNode", "_safeIsVNode")]
            } else {
                std::vec![("createVNode", "_createVNode")]
            };
            assert_eq!(imports, expected);
            let specifiers = plain
                .imports
                .iter()
                .map(|import| format!("{} as {}", import.export, import.alias))
                .collect::<std::vec::Vec<_>>()
                .join(", ");
            assert_eq!(
                &plain.preamble[..plain.sections.imports_len],
                format!("import {{ {specifiers} }} from \"vue\"\n")
            );
            let emit = if mapped { recorded.emit } else { plain };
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
            "/../../tests/tooling/support/l4-component-child-policy.ts"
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

#[test]
fn old_literal_and_fixed_helper_mask_remain_complete_for_canonical_entry() {
    assert_eq!(core::mem::size_of::<RuntimeHelpers>(), 8);
    let _public_literal = DomEmit {
        preamble: Default::default(),
        code: Default::default(),
        helpers: Default::default(),
        sections: DomEmitSections {
            imports_len: 0,
            assets_start: 0,
            assets_end: 0,
            return_expr_start: 0,
            return_expr_end: 0,
        },
    };
    let arena = Allocator::default();
    let source = "const Local = ObjectComponent; const slotValue = getSlotValue(\"function\"); const render = () => receive(<Local id={read(\"id\")}>{slotValue}</Local>);";
    let mut lowered = lower(&arena, source, "identifier-function-slots");
    let facts = run_transform_with_profile(
        &mut lowered,
        &mut NoObserver,
        TransformProfile::DEFAULT
            .without_static_analysis()
            .without_complexity_analysis(),
    );
    let options = DomEmitOptions {
        prefix_identifiers: false,
        hoist_static: false,
        ..DomEmitOptions::DEFAULT
    };
    let emitted = emit_dom_with_options(&lowered, &facts, &options).unwrap();
    assert_eq!(
        emitted.helpers.imports().collect::<std::vec::Vec<_>>(),
        [("createVNode", "_createVNode"), ("isVNode", "_isVNode")]
    );
    assert_eq!(
        &emitted.preamble[..emitted.sections.imports_len],
        "const { createVNode: _createVNode, isVNode: _isVNode } = Vue\n"
    );
}
