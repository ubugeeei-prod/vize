//! Current-data component values and selectors use the same SSR runtime contract.
#![expect(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "fixture ownership and execution are asserted"
)]
use std::{
    io::Write,
    process::{Command, Stdio},
};
use vize_atelier_ssr::{SsrCompilerOptions, compile_l2_to_ssr};
use vize_l0::{Allocator, Box, Span, Vec};
use vize_l2::{
    expr::{ExprRef, JsExpr},
    op::{
        BindOp, BindingOp, CalleeValue, ComponentCallee, ComponentOp, DynamicName,
        FrameworkSelection, Op, Region,
    },
};

fn at(source: &str, text: &str) -> Span {
    let start = source.find(text).expect("authored fixture span") as u32;
    Span::new(start, start + text.len() as u32)
}
fn expression<'a>(arena: &'a Allocator, source: &'a str, text: &'a str) -> ExprRef<'a> {
    ExprRef::Js(JsExpr::parse_in(arena, text, at(source, text)).unwrap())
}
fn binding<'a>(
    arena: &'a Allocator,
    source: &'a str,
    name: &'a str,
    value: &'a str,
    spelling: &str,
) -> BindingOp<'a> {
    BindingOp::Bind(Box::new_in(
        BindOp {
            name: Some(DynamicName::Static(name)),
            value: Some(expression(arena, source, value)),
            modifiers: Vec::new_in(&arena),
            span: at(source, spelling),
        },
        &arena,
    ))
}
fn root<'a>(arena: &'a Allocator, source: &'a str, framework: bool, nested: bool) -> Region<'a> {
    let mut bindings = Vec::from_iter_in(
        [
            binding(arena, source, "is", "read(\"is\")", "is={read(\"is\")}"),
            binding(arena, source, "id", "read(\"id\")", "id={read(\"id\")}"),
        ],
        &arena,
    );
    let callee = if framework {
        bindings.insert(1, binding(arena, source, "is", "choose()", "is={choose()}"));
        ComponentCallee::FrameworkSelection(FrameworkSelection::binding(&bindings, 1).unwrap())
    } else {
        ComponentCallee::DirectValue(
            Box::new_in(
                CalleeValue {
                    expression: expression(arena, source, "registry.Current"),
                    span: at(source, "registry.Current"),
                },
                &arena,
            ),
            vize_l2::op::ComponentChildren::Slots,
        )
    };
    let start = if nested {
        source.find("<registry.Current").unwrap() as u32
    } else {
        0
    };
    let end = source.find("/>").unwrap() as u32 + 2;
    let component = Op::Component(Box::new_in(
        ComponentOp {
            callee,
            attributes: Vec::new_in(&arena),
            bindings,
            children: Region {
                ops: Vec::new_in(&arena),
            },
            span: Span::new(start, end),
        },
        &arena,
    ));
    let mut region = Region {
        ops: Vec::from_iter_in([component], &arena),
    };
    if nested {
        region = Region {
            ops: Vec::from_iter_in(
                [Op::Component(Box::new_in(
                    ComponentOp {
                        callee: ComponentCallee::Asset("Outer"),
                        attributes: Vec::new_in(&arena),
                        bindings: Vec::new_in(&arena),
                        children: region,
                        span: Span::new(0, source.len() as u32),
                    },
                    &arena,
                ))],
                &arena,
            ),
        };
    }
    region
}

#[test]
fn direct_values_and_exact_framework_selectors_match_frozen_actual_ssr_and_vnode_fallback() {
    let frozen: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../tests/_fixtures/differential/jsx/ssr-component-callee-reference-20261203.json"
    ))
    .unwrap();
    let mut packets = std::vec::Vec::new();
    for case in frozen["cases"].as_array().unwrap() {
        let arena = Allocator::new();
        let source = case["markup"].as_str().unwrap();
        let root = root(
            &arena,
            source,
            case["kind"] == "framework",
            case["id"] == "direct-in-vnode-slot-fallback",
        );
        let result = compile_l2_to_ssr(&arena, source, &root, &SsrCompilerOptions::default())
            .expect("this concrete callee surface must emit from the shared string plan");
        packets.push(serde_json::json!({"id":case["id"],"code":result.code.as_str(),"preamble":result.preamble.as_str()}));
    }
    let mut node = Command::new("node")
        .arg(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/tooling/support/ssr-component-callee-contract.ts"
        ))
        .env("NODE_ENV", "development")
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
