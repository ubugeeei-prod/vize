use super::collect_region;
use vize_shared_lib::Allocator;

#[test]
fn host_empty_contributes_expression_and_element_indexes() {
    let source = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/tsrx/mount/empty-consumers.tsrx"
    ));
    let allocator = Allocator::new();
    let module = vize_ir_l1::markup::tsrx::parse(&allocator, source);
    let lowered = vize_ir_l2::lang::tsrx::lower(&allocator, &module).unwrap();
    let mut expressions = std::vec::Vec::new();
    let mut elements = std::vec::Vec::new();
    collect_region(
        lowered.regions()[0].artifact().root(),
        &mut expressions,
        &mut elements,
    );
    assert_eq!(
        expressions
            .iter()
            .map(|expression| expression.source())
            .collect::<std::vec::Vec<_>>(),
        [
            "rows",
            "const row",
            "row.text",
            "label",
            "label",
            "label",
            "label.length",
            "label",
            "label"
        ]
    );
    assert_eq!(
        elements
            .iter()
            .map(|element| element.start)
            .collect::<std::vec::Vec<_>>(),
        [
            "<main>",
            "<p>",
            "<section",
            "<svg>",
            "<title>",
            "<circle",
            "<Badge",
            "<p>{label.length}",
            "<aside"
        ]
        .map(|text| source.find(text).unwrap() as u32)
    );
}
