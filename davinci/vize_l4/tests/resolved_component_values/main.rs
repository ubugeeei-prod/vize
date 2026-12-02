//! Explicit current-data asset/runtime policies and frontend-owned alias inputs.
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
        BindOp, BindingOp, ComponentCallee, ComponentChildren, ComponentOp, ComponentRuntimeValue,
        DynamicName, InterpolationOp, Op, Region,
    },
};
use vize_l4::targets::dom::artifact::{
    DomEmitAliases, DomEmitMode, DomEmitOptions, DomHelperAlias, DomRuntimeSource,
    SlotProbeAliases, canonical_dom_helpers, emit_dom_recorded_with_imports, emit_dom_with_imports,
    supported_dom_helper_aliases,
};
fn at(source: &str, text: &str) -> Span {
    let owner = source.find('<').unwrap();
    let start = (owner + source[owner..].find(text).expect("fixture spelling")) as u32;
    Span::new(start, start + text.len() as u32)
}
fn expr<'a>(arena: &'a Allocator, source: &'a str, text: &'a str) -> ExprRef<'a> {
    ExprRef::Js(JsExpr::parse_in(arena, text, at(source, text)).unwrap())
}
fn lower<'a>(arena: &'a Allocator, source: &'a str, id: &str) -> Lowered<'a> {
    let (tag, callee, array) = match id {
        "unregistered-asset-slots" => (
            "MissingWidget",
            ComponentCallee::ResolvedAssetSlots("MissingWidget"),
            false,
        ),
        "unbound-keepalive-is-an-asset-with-array-children" => (
            "KeepAlive",
            ComponentCallee::ResolvedAssetArray("KeepAlive"),
            true,
        ),
        "unbound-fragment-is-a-runtime-value"
        | "fragment-imports-cannot-capture-unresolved-typeof-references" => (
            "Fragment",
            ComponentCallee::RuntimeValue(
                ComponentRuntimeValue::Fragment,
                ComponentChildren::Array,
            ),
            true,
        ),
        "registered-asset-slots"
        | "asset-resolution-stays-in-each-callback-invocation"
        | "callback-bindings-do-not-capture-runtime-imports"
        | "escaped-bindings-retain-values-and-cannot-capture-imports" => (
            "Widget",
            ComponentCallee::ResolvedAssetSlots("Widget"),
            false,
        ),
        _ => panic!("frozen fixture id"),
    };
    let literal = id == "escaped-bindings-retain-values-and-cannot-capture-imports";
    let text = if literal {
        "\"_resolveComponent _createVNode _Fragment _isVNode\""
    } else {
        "read(\"slot\")"
    };
    let payload = Box::new_in(
        InterpolationOp {
            expression: expr(arena, source, text),
            raw_html: false,
            span: at(source, text),
        },
        &arena,
    );
    let child = if array || literal {
        Op::ChildValue(payload)
    } else {
        Op::SlotProbeOnce(payload)
    };
    let start = source.find('<').unwrap();
    let end = source.find(&format!("</{tag}>")).unwrap() + tag.len() + 3;
    let component = ComponentOp {
        callee,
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
    assert_eq!(sealed.node_count(), 3);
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
fn assets_and_runtime_fragment_use_actual_frontend_aliases_without_eager_resolution() {
    let frozen:serde_json::Value=serde_json::from_str(include_str!("../../../../tests/_fixtures/differential/jsx/resolved-asset-runtime-reference-20261203.json")).unwrap();
    assert_eq!(frozen["cases"].as_array().unwrap().len(), 8);
    let mut packets = std::vec::Vec::new();
    for case in frozen["cases"].as_array().unwrap() {
        let arena = Allocator::default();
        let source = case["source"].as_str().unwrap();
        let id = case["id"].as_str().unwrap();
        let mut lowered = lower(&arena, source, id);
        let Op::Component(component) = &lowered.artifact.root.ops[0] else {
            panic!("component");
        };
        let span = component.span;
        let runtime = component.callee.runtime_value().is_some();
        let probe = matches!(component.children.ops[0], Op::SlotProbeOnce(_));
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
        let helpers = [
            DomHelperAlias {
                export: "resolveComponent",
                alias: "_safeResolve",
            },
            DomHelperAlias {
                export: "Fragment",
                alias: "_safeFragment",
            },
            DomHelperAlias {
                export: "createVNode",
                alias: "_safeCreate",
            },
            DomHelperAlias {
                export: "isVNode",
                alias: "_safeIsVNode",
            },
        ];
        let aliases = DomEmitAliases {
            helpers: &helpers,
            slot_probe: Some(SlotProbeAliases {
                is_slot: "_safeIsSlot",
                is_vnode: "_safeIsVNode",
            }),
        };
        let plain = emit_dom_with_imports(&lowered, &facts, &options, aliases).unwrap();
        let recorded = emit_dom_recorded_with_imports(&lowered, &facts, &options, aliases).unwrap();
        assert_eq!(plain, recorded.emit);
        assert_eq!(plain.runtime, DomRuntimeSource::Module("vue".into()));
        assert_eq!(plain.sections.assets_start, plain.sections.assets_end);
        let imports = plain
            .imports
            .iter()
            .map(|import| (import.export, import.alias.as_str()))
            .collect::<std::vec::Vec<_>>();
        let expected = if runtime {
            std::vec![
                ("createVNode", "_safeCreate"),
                ("Fragment", "_safeFragment")
            ]
        } else if probe {
            std::vec![
                ("resolveComponent", "_safeResolve"),
                ("createVNode", "_safeCreate"),
                ("isVNode", "_safeIsVNode")
            ]
        } else {
            std::vec![
                ("resolveComponent", "_safeResolve"),
                ("createVNode", "_safeCreate")
            ]
        };
        assert_eq!(imports, expected);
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
            "/../../tests/tooling/support/l4-resolved-asset-values.ts"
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
fn override_capabilities_are_explicit_and_unsupported_exports_are_not_ignored() {
    let canonical = canonical_dom_helpers().collect::<std::vec::Vec<_>>();
    assert_eq!(canonical.len(), 45);
    let unique = canonical
        .iter()
        .map(|(_, alias)| *alias)
        .collect::<std::collections::BTreeSet<_>>();
    assert_eq!(unique.len(), 45);
    let exports = canonical
        .iter()
        .map(|(export, _)| *export)
        .collect::<std::collections::BTreeSet<_>>();
    assert_eq!(exports.len(), 45);
    assert_eq!(
        supported_dom_helper_aliases().collect::<std::vec::Vec<_>>(),
        [
            ("resolveComponent", "_resolveComponent"),
            ("Fragment", "_Fragment"),
            ("createVNode", "_createVNode"),
            ("isVNode", "_isVNode")
        ]
    );
    let arena = Allocator::default();
    let source =
        "const render = () => report(<Widget id={read(\"id\")}>{read(\"slot\")}</Widget>);";
    let lowered = lower(&arena, source, "registered-asset-slots");
    let unsupported = [DomHelperAlias {
        export: "normalizeClass",
        alias: "_renamedClass",
    }];
    assert!(
        emit_dom_with_imports(
            &lowered,
            &Default::default(),
            &DomEmitOptions::DEFAULT,
            DomEmitAliases {
                helpers: &unsupported,
                ..DomEmitAliases::default()
            }
        )
        .is_err()
    );
}
