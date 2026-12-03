use super::collect_region;
use vize_l0::{Allocator, Span, Vec};
use vize_l2::{
    artifact::Builder,
    expr::{ExprRef, JsExpr},
    op::Namespace,
};

#[test]
fn host_and_nested_values_are_indexed_without_discarding_lazy_elements() {
    let arena = Allocator::default();
    let source = "f(<p>{value}</p>)";
    let whole = Span::new(0, source.len() as u32);
    let host = ExprRef::Js(JsExpr::parse_render_in(&arena, source, whole).unwrap());
    let value = ExprRef::Js(JsExpr::parse_in(&arena, "value", Span::new(6, 11)).unwrap());
    let mut builder = Builder::new(&arena, source).unwrap();
    builder
        .region()
        .render_expr(host, whole, |regions, _| {
            regions
                .region(Span::new(2, 16), |children, _| {
                    children
                        .element(
                            "p",
                            Namespace::Html,
                            Vec::new_in(&&arena),
                            Span::new(2, 16),
                            |children, _| {
                                children.child_value(value, Span::new(5, 12)).unwrap();
                            },
                        )
                        .unwrap();
                })
                .unwrap();
        })
        .unwrap();
    let artifact = builder.finish().unwrap();
    let mut expressions = std::vec::Vec::new();
    let mut elements = std::vec::Vec::new();
    collect_region(artifact.root(), &mut expressions, &mut elements);
    assert_eq!(
        expressions
            .iter()
            .map(ExprRef::source)
            .collect::<std::vec::Vec<_>>(),
        [source, "value"]
    );
    assert_eq!(
        elements
            .iter()
            .map(|element| element.start)
            .collect::<std::vec::Vec<_>>(),
        [2]
    );
}
