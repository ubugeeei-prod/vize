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
