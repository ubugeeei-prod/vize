use super::Retained;
use vize_shared_lib::Allocator;

#[test]
fn host_empty_expressions_remain_available_to_the_retained_generator() {
    let source = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../../tests/_fixtures/tsrx/mount/empty-consumers.tsrx"
    ));
    let allocator = Allocator::new();
    let module = vize_ir_l1::markup::tsrx::parse(&allocator, source);
    let lowered = vize_ir_l2::lang::tsrx::lower(&allocator, &module).unwrap();
    let retained = Retained::collect(&allocator, lowered.regions()[0].artifact().root());
    let mut expressions: std::vec::Vec<_> = retained
        .source
        .values()
        .map(|expression| (expression.span.start, expression.source))
        .collect();
    expressions.sort_unstable();
    assert_eq!(
        expressions
            .iter()
            .map(|(_, text)| *text)
            .collect::<std::vec::Vec<_>>(),
        [
            "rows",
            "row.text",
            "label",
            "label",
            "label",
            "label.length",
            "label",
            "label"
        ]
    );
}
