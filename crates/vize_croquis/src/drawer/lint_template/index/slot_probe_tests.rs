use super::collect_region;
use vize_l0::{Allocator, Box, Span, Vec as ArenaVec};
use vize_l2::{
    artifact::Builder,
    expr::{ExprRef, JsExpr},
    op::{CalleeValue, ComponentCallee, ComponentChildren},
};

fn at(source: &str, text: &str) -> Span {
    let start = u32::try_from(source.find(text).unwrap()).unwrap();
    Span::new(start, start + u32::try_from(text.len()).unwrap())
}

#[test]
fn direct_callee_precedes_props_and_declared_probe_reads_in_the_index() {
    let arena = Allocator::default();
    let source = "<ui.A {...props}>{value}</ui.A>";
    let expr = |text| ExprRef::Js(JsExpr::parse_in(&arena, text, at(source, text)).unwrap());
    let target = expr("ui.A");
    let props = expr("props");
    let value = expr("value");
    let mut builder = Builder::new(&arena, source).unwrap();
    builder
        .component_callee(
            ComponentCallee::DirectValue(
                Box::new_in(
                    CalleeValue {
                        expression: target,
                        span: target.span(),
                    },
                    &&arena,
                ),
                ComponentChildren::Slots,
            ),
            ArenaVec::new_in(&&arena),
            Span::new(0, source.len() as u32),
            |region, _| {
                region.spread(props, at(source, "{...props}")).unwrap();
                region
                    .slot_probe_late(value, at(source, "{value}"))
                    .unwrap();
            },
        )
        .unwrap();
    let tree = builder.finish().unwrap();
    let mut expressions = Vec::new();
    let mut elements = Vec::new();
    collect_region(tree.root(), &mut expressions, &mut elements);
    assert_eq!(
        expressions
            .iter()
            .map(|expression| expression.source())
            .collect::<Vec<_>>(),
        ["ui.A", "props", "value"]
    );
    assert_eq!(elements.len(), 1);
}

#[test]
fn retained_slot_host_and_regions_remain_ordered_without_runtime_callee_operands() {
    use vize_l2::op::{ComponentRuntimeValue, Namespace};
    for object in [false, true] {
        let arena = Allocator::default();
        let source = if object {
            "{ head: () => <i>{value}</i> }"
        } else {
            "() => <i>{value}</i>"
        };
        let whole = Span::new(0, source.len() as u32);
        let host = ExprRef::Js(JsExpr::parse_render_in(&arena, source, whole).unwrap());
        let value = ExprRef::Js(JsExpr::parse_in(&arena, "value", at(source, "value")).unwrap());
        let mut builder = Builder::new(&arena, source).unwrap();
        builder
            .component_callee(
                ComponentCallee::RuntimeValue(
                    ComponentRuntimeValue::Fragment,
                    ComponentChildren::Array,
                ),
                ArenaVec::new_in(&&arena),
                whole,
                |children, _| {
                    let roots = |regions: &mut vize_l2::artifact::RenderExprBuilder<'_, '_>, _| {
                        regions
                            .region(at(source, "<i>{value}</i>"), |region, _| {
                                region
                                    .element(
                                        "i",
                                        Namespace::Html,
                                        ArenaVec::new_in(&&arena),
                                        at(source, "<i>{value}</i>"),
                                        |children, _| {
                                            children.child_value(value, value.span()).unwrap();
                                        },
                                    )
                                    .unwrap();
                            })
                            .unwrap();
                    };
                    if object {
                        children.slot_object_properties(host, whole, roots).unwrap();
                    } else {
                        children.default_slot_value(host, whole, roots).unwrap();
                    }
                },
            )
            .unwrap();
        let tree = builder.finish().unwrap();
        let mut expressions = std::vec::Vec::new();
        let mut elements = std::vec::Vec::new();
        collect_region(tree.root(), &mut expressions, &mut elements);
        assert_eq!(
            expressions
                .iter()
                .map(|expr| expr.source())
                .collect::<std::vec::Vec<_>>(),
            [source, "value"]
        );
        assert_eq!(elements.len(), 2);
        assert_eq!(tree.node_count(), 4);
    }
}
