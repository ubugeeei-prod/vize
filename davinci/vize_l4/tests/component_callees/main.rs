//! Component callee roles are independent of authored props and their spelling.
#![expect(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "fixture ownership is asserted"
)]
use std::{
    io::Write,
    process::{Command, Stdio},
};
use vize_l0::{Allocator, Box, Span, Vec};
use vize_l1_to_l2::{Lowered, lower::LegacyCaps};
use vize_l2::{
    artifact::{L2Template, L2TemplateParts, LoweringFeatures, OpFamily},
    expr::{ExprRef, JsExpr},
    op::{
        BindOp, BindingOp, CalleeValue, ComponentCallee, ComponentOp, DynamicName,
        FrameworkSelection, Op, Region, RenderExprOp, RenderExprRegion,
    },
};
use vize_l4::targets::dom::artifact::{DomEmitOptions, emit_dom_recorded_with_options};

fn at(source: &str, text: &str) -> Span {
    let start = source.find(text).expect("authored fixture text") as u32;
    Span::new(start, start + text.len() as u32)
}
fn expr<'a>(arena: &'a Allocator, source: &'a str, text: &'a str) -> ExprRef<'a> {
    ExprRef::Js(JsExpr::parse_in(arena, text, at(source, text)).unwrap())
}
fn bind<'a>(
    arena: &'a Allocator,
    source: &'a str,
    name: &'a str,
    value: &'a str,
    text: &str,
) -> BindingOp<'a> {
    BindingOp::Bind(Box::new_in(
        BindOp {
            name: Some(DynamicName::Static(name)),
            value: Some(expr(arena, source, value)),
            modifiers: Vec::new_in(&arena),
            span: at(source, text),
        },
        &arena,
    ))
}
fn lower<'a>(
    arena: &'a Allocator,
    source: &'a str,
    framework: Option<usize>,
    host: bool,
) -> Lowered<'a> {
    let whole = Span::new(0, source.len() as u32);
    let start = source.find('<').unwrap() as u32;
    let end = source.rfind('>').unwrap() as u32 + 1;
    let span = Span::new(start, end);
    let mut bindings = Vec::new_in(&arena);
    bindings.push(bind(
        arena,
        source,
        "is",
        "read(\"is\")",
        "is={read(\"is\")}",
    ));
    bindings.push(bind(
        arena,
        source,
        "id",
        "read(\"id\")",
        "id={read(\"id\")}",
    ));
    if let Some(index) = framework {
        bindings.insert(
            index,
            bind(arena, source, "is", "choose()", "is={choose()}"),
        );
    }
    let callee = if let Some(index) = framework {
        ComponentCallee::FrameworkSelection(FrameworkSelection::binding(&bindings, index).unwrap())
    } else {
        ComponentCallee::DirectValue(
            Box::new_in(
                CalleeValue {
                    expression: expr(arena, source, "registry.Current"),
                    span: at(source, "registry.Current"),
                },
                &arena,
            ),
            vize_l2::op::ComponentChildren::Slots,
        )
    };
    let component = Op::Component(Box::new_in(
        ComponentOp {
            callee,
            attributes: Vec::new_in(&arena),
            bindings,
            children: Region {
                ops: Vec::new_in(&arena),
            },
            span,
        },
        &arena,
    ));
    let owned = Region {
        ops: Vec::from_iter_in([component], &arena),
    };
    let root = if host {
        Region {
            ops: Vec::from_iter_in(
                [Op::RenderExpr(Box::new_in(
                    RenderExprOp {
                        expression: ExprRef::Js(
                            JsExpr::parse_render_in(arena, source, whole).unwrap(),
                        ),
                        regions: Vec::from_iter_in(
                            [RenderExprRegion {
                                span,
                                region: owned,
                            }],
                            &arena,
                        ),
                        span: whole,
                    },
                    &arena,
                ))],
                &arena,
            ),
        }
    } else {
        owned
    };
    let mut parts = L2TemplateParts::new(source, root);
    parts.features = LoweringFeatures::EMPTY.observing(OpFamily::SlotCarrier);
    if host {
        parts.features = parts.features.observing(OpFamily::RenderExpr);
    }
    let sealed = L2Template::try_new(parts).unwrap();
    assert_eq!(sealed.node_count(), 4 + u32::from(host));
    Lowered {
        allocator: arena,
        op_count: sealed.node_count(),
        artifact: sealed.into_parts(),
        diagnostics: Default::default(),
        consumed_expressions: Default::default(),
        caps: LegacyCaps::VUE3,
    }
}

fn execute(script: &str) {
    let mut child = Command::new("node")
        .arg("--input-type=commonjs")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(script.as_bytes())
        .unwrap();
    let output = child.wait_with_output().unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
}

#[test]
fn direct_value_runs_once_before_props_and_keeps_the_authored_is() {
    let arena = Allocator::default();
    let source = "receive(<registry.Current is={read(\"is\")} id={read(\"id\")}/>)";
    let lowered = lower(&arena, source, None, true);
    let recorded =
        emit_dom_recorded_with_options(&lowered, &Default::default(), &DomEmitOptions::DEFAULT)
            .unwrap();
    let callee = at(source, "registry.Current");
    assert!(recorded.links.iter().any(|link| {
        link.authored == callee
            && recorded
                .emit
                .code
                .get(link.generated.start as usize..link.generated.end as usize)
                == Some("registry.Current")
    }));
    execute(&format!(
        r#"
const assert=require('node:assert/strict'), events=[], component={{kind:'direct'}};
const registry={{get Current(){{events.push(['callee',this===registry]);return component;}}}};
const read=name=>{{events.push(['prop',name]);return name+':value';}};
const receive=node=>{{events.push(['receive']);return node;}};
const Vue={{createVNode(type,props){{events.push(['vnode']);return {{type,props}};}},
resolveComponent(){{throw Error('asset resolution');}},resolveDynamicComponent(){{throw Error('dynamic selection');}}}};
{}
{}
const first=render({{}},[]);
assert.deepEqual(first,{{type:component,props:{{is:'is:value',id:'id:value'}}}});
assert.deepEqual(events,[['callee',true],['prop','is'],['prop','id'],['vnode'],['receive']]);
"#,
        recorded.emit.preamble, recorded.emit.code
    ));
}

#[test]
fn framework_selection_skips_only_its_actual_binding_and_retains_same_named_props() {
    let arena = Allocator::default();
    let source = "receive(<component is={choose()} is={read(\"is\")} id={read(\"id\")}/>)";
    let lowered = lower(&arena, source, Some(0), true);
    let recorded =
        emit_dom_recorded_with_options(&lowered, &Default::default(), &DomEmitOptions::DEFAULT)
            .unwrap();
    execute(&format!(
        r#"
const assert=require('node:assert/strict'), events=[], component={{kind:'selected'}};
const choose=()=>{{events.push(['selector']);return 'Widget';}};
const read=name=>{{events.push(['prop',name]);return name+':value';}};
const receive=node=>{{events.push(['receive']);return node;}};
const Vue={{createVNode(type,props){{events.push(['vnode']);return {{type,props}};}},
resolveComponent(){{throw Error('asset resolution');}},resolveDynamicComponent(value){{events.push(['resolve',value]);return component;}}}};
{}
{}
const first=render({{}},[]);
assert.deepEqual(first,{{type:component,props:{{is:'is:value',id:'id:value'}}}});
assert.deepEqual(events,[['selector'],['resolve','Widget'],['prop','is'],['prop','id'],['vnode'],['receive']]);
"#,
        recorded.emit.preamble, recorded.emit.code
    ));
}

#[test]
fn ordinary_framework_props_keep_same_named_dynamic_patch_entries() {
    let arena = Allocator::default();
    let source = "<component is={read(\"is\")} is={choose()} id={read(\"id\")}/>";
    let lowered = lower(&arena, source, Some(1), false);
    let recorded =
        emit_dom_recorded_with_options(&lowered, &Default::default(), &DomEmitOptions::DEFAULT)
            .unwrap();
    execute(&format!(
        r#"
const assert=require('node:assert/strict'), events=[], component={{kind:'selected'}};
const choose=()=>{{events.push(['selector']);return 'Widget';}};
const read=name=>{{events.push(['prop',name]);return name+':value';}};
const Vue={{openBlock(){{events.push(['open']);}},createBlock(type,props,children,flag,dynamicProps){{events.push(['vnode']);return {{type,props,children,flag,dynamicProps}};}},
resolveComponent(){{throw Error('asset resolution');}},resolveDynamicComponent(value){{events.push(['resolve',value]);return component;}}}};
{}
{}
assert.deepEqual(render({{}},[]),{{type:component,props:{{is:'is:value',id:'id:value'}},children:null,flag:8,dynamicProps:['is','id']}});
assert.deepEqual(events,[['open'],['selector'],['resolve','Widget'],['prop','is'],['prop','id'],['vnode']]);
"#,
        recorded.emit.preamble, recorded.emit.code
    ));
}
