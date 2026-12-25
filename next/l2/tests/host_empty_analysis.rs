use vize_ir_l2::{
    analysis::{static_facts, template_complexity},
    provenance::NoProvenance,
};
use vize_shared_lib::{Allocator, id::NodeId};

#[test]
fn host_empty_analysis_consumes_every_page_id_at_the_enclosing_depth() {
    let source = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/tsrx/mount/empty-consumers.tsrx"
    ));
    let allocator = Allocator::new();
    let module = vize_ir_l1::markup::tsrx::parse(&allocator, source);
    let lowered = vize_ir_l2::lang::tsrx::lower(&allocator, &module).unwrap();
    let artifact = lowered.regions()[0].artifact();
    let root = artifact.root();
    let count = artifact.node_count();
    let facts = static_facts::run(root, count, &mut NoProvenance);
    let ids = [0, 2, 4, 6, 7, 9, 10, 12, 14];
    assert_eq!(
        (0..count)
            .filter(|index| facts.get(NodeId::from_index(*index).unwrap()).is_some())
            .collect::<std::vec::Vec<_>>(),
        ids
    );
    let complexity = template_complexity::run(root, count);
    assert_eq!(complexity.max_nesting, 1);
}
