use super::Walk;
use vize_shared_lib::Allocator;

#[test]
fn host_empty_nodes_keep_page_ids_without_inheriting_item_aliases() {
    let source = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/tsrx/mount/empty-consumers.tsrx"
    ));
    let allocator = Allocator::new();
    let module = vize_ir_l1::markup::tsrx::parse(&allocator, source);
    let lowered = vize_ir_l2::lang::tsrx::lower(&allocator, &module).unwrap();
    let artifact = lowered.regions()[0].artifact();
    let mut walk = Walk::default();
    walk.region(artifact.root(), None);
    assert_eq!(walk.nodes.len(), artifact.node_count() as usize);
    let owners: std::vec::Vec<_> = walk
        .nodes
        .iter()
        .filter(|node| node.kind == "ui.element" || node.kind == "ui.component")
        .map(|node| (node.name.as_deref().unwrap(), node.id, node.parent))
        .collect();
    assert_eq!(
        owners,
        [
            ("main", 0, None),
            ("p", 2, Some(1)),
            ("section", 4, Some(0)),
            ("svg", 6, Some(4)),
            ("title", 7, Some(6)),
            ("circle", 9, Some(6)),
            ("Badge", 10, Some(4)),
            ("p", 12, Some(4)),
            ("aside", 14, Some(0))
        ]
    );
    assert_eq!(
        walk.nodes
            .iter()
            .map(|node| node.id)
            .collect::<std::vec::Vec<_>>(),
        (0..artifact.node_count()).collect::<std::vec::Vec<_>>()
    );
}
