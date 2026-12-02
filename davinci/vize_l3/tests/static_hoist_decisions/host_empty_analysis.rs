use davinci_test_support::static_facts_reference::{self, StaticLevel as OldLevel};
use vize_l0::{Allocator, id::NodeId};
use vize_l2::{analysis::template_complexity, provenance::NoProvenance};
use vize_l3::decision::{StaticLevel, build_static_owner_decisions};

#[test]
fn host_empty_analysis_consumes_every_page_id_at_the_enclosing_depth() {
    let source = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/tsrx/mount/empty-consumers.tsrx"
    ));
    let allocator = Allocator::new();
    let module = vize_l1::markup::tsrx::parse(&allocator, source);
    let lowered = vize_l2::lang::tsrx::lower(&allocator, &module).unwrap();
    let artifact = lowered.regions()[0].artifact();
    let root = artifact.root();
    let count = artifact.node_count();
    let analysis = build_static_owner_decisions(root).unwrap();
    assert!(core::ptr::eq(analysis.root(), root));
    assert_eq!(analysis.node_count(), count);
    let facts = analysis.owners();
    let ids = [0, 2, 4, 6, 7, 9, 10, 12, 14];
    assert_eq!(
        (0..count)
            .filter(|index| facts.get(NodeId::from_index(*index).unwrap()).is_some())
            .collect::<std::vec::Vec<_>>(),
        ids
    );
    let original = static_facts_reference::run(root, count, &mut NoProvenance);
    assert_eq!(facts.len(), original.len());
    for (id, old) in original.sorted_entries() {
        let current = facts.get(id).unwrap();
        let level = match old.level {
            OldLevel::NotStatic => StaticLevel::Dynamic,
            OldLevel::HasDynamicText => StaticLevel::DynamicText,
            OldLevel::FullyStatic => StaticLevel::Static,
        };
        assert_eq!(current.static_level, level);
        assert_eq!(current.hoist.subtree(), level == StaticLevel::Static);
        assert_eq!(current.hoist.props(), old.props_hoistable);
        assert_eq!(current.nested_static, old.nested_static);
        assert_eq!(current.native_descendants, old.native_descendants);
        assert_eq!(current.foreign, old.foreign);
    }
    let complexity = template_complexity::run(root, count);
    assert_eq!(complexity.max_nesting, 1);
}
