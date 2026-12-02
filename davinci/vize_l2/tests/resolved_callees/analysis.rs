use super::*;
use vize_l2::{
    analysis::{static_facts, template_complexity},
    provenance::NoProvenance,
};

#[test]
fn new_roles_keep_prop_ids_complexity_and_descendant_lattice_without_fake_callee() {
    let arena = Allocator::default();
    let source = "<Fragment is={a ? b : c}><i/></Fragment>";
    let prop_span = at(source, "a ? b : c");
    let value = ExprRef::Js(JsExpr::parse_in(&arena, "a ? b : c", prop_span).unwrap());
    for callee in [
        ComponentCallee::ResolvedAssetSlots("Fragment"),
        ComponentCallee::ResolvedAssetArray("Fragment"),
        ComponentCallee::RuntimeValue(ComponentRuntimeValue::Fragment, ComponentChildren::Slots),
        ComponentCallee::RuntimeValue(ComponentRuntimeValue::Fragment, ComponentChildren::Array),
    ] {
        let mut builder = Builder::new(&arena, source).unwrap();
        builder
            .component_callee(
                callee,
                Vec::new_in(&&arena),
                whole(source),
                |children, owner| {
                    assert_eq!(owner.index(), 0);
                    assert_eq!(
                        children
                            .bind("is", at(source, "is"), value, at(source, "is={a ? b : c}"))
                            .unwrap()
                            .index(),
                        1
                    );
                    assert_eq!(
                        children
                            .element(
                                "i",
                                Namespace::Html,
                                Vec::new_in(&&arena),
                                at(source, "<i/>"),
                                |_, _| {}
                            )
                            .unwrap()
                            .index(),
                        2
                    );
                },
            )
            .unwrap();
        let tree = builder.finish().unwrap();
        assert_eq!(tree.node_count(), 3);
        let mut visits = std::vec::Vec::new();
        let mut operands = std::vec::Vec::new();
        tree.visit_events(&mut |event| {
            if let NodeEvent::Enter { id, node, .. } = event {
                visits.push((id.index(), node.mnemonic()));
                assert!(!matches!(node, NodeRef::Callee(_)));
                node.for_each_expression(&mut |expr| operands.push((id.index(), expr.span())));
            }
        })
        .unwrap();
        assert_eq!(
            visits,
            [(0, "ui.component"), (1, "ui.bind"), (2, "ui.element")]
        );
        assert_eq!(operands, [(1, prop_span)]);
        let complexity = template_complexity::run(tree.root(), tree.node_count());
        assert_eq!(
            complexity
                .contributions
                .iter()
                .map(|row| (row.op.unwrap().index(), row.cyclomatic))
                .collect::<std::vec::Vec<_>>(),
            [(1, 1)]
        );
        let facts = static_facts::run(tree.root(), tree.node_count(), &mut NoProvenance);
        assert_eq!(
            facts.get(vize_l0::id::NodeId::FIRST).unwrap().level,
            static_facts::StaticLevel::NotStatic
        );
        assert_eq!(
            facts
                .get(vize_l0::id::NodeId::from_index(2).unwrap())
                .unwrap()
                .level,
            static_facts::StaticLevel::FullyStatic
        );
        let mut walk = PageWalk::new();
        let mut parts = tree.into_parts();
        vize_l2::walk::visit_ops(&mut walk, &mut parts.root.ops, &mut |_, _| {});
        assert_eq!(walk.minted(), 3);
        assert_eq!(L2Template::try_new(parts).unwrap().node_count(), 3);
    }
}

#[test]
fn runtime_and_resolved_components_keep_every_lazy_host_descendant_dynamic() {
    let arena = Allocator::default();
    let source = "f(<Fragment><i/></Fragment>)";
    let span = whole(source);
    let host = ExprRef::Js(JsExpr::parse_render_in(&arena, source, span).unwrap());
    let mut pages = std::vec::Vec::new();
    for callee in [
        ComponentCallee::ResolvedAssetSlots("Fragment"),
        ComponentCallee::ResolvedAssetArray("Fragment"),
        ComponentCallee::RuntimeValue(ComponentRuntimeValue::Fragment, ComponentChildren::Slots),
        ComponentCallee::RuntimeValue(ComponentRuntimeValue::Fragment, ComponentChildren::Array),
    ] {
        let mut builder = Builder::new(&arena, source).unwrap();
        builder
            .region()
            .render_expr(host, span, |regions, _| {
                regions
                    .region(at(source, "<Fragment><i/></Fragment>"), |region, _| {
                        region
                            .component_callee(
                                callee,
                                Vec::new_in(&&arena),
                                at(source, "<Fragment><i/></Fragment>"),
                                |children, _| {
                                    children
                                        .element(
                                            "i",
                                            Namespace::Html,
                                            Vec::new_in(&&arena),
                                            at(source, "<i/>"),
                                            |_, _| {},
                                        )
                                        .unwrap();
                                },
                            )
                            .unwrap();
                    })
                    .unwrap();
            })
            .unwrap();
        let tree = builder.finish().unwrap();
        assert_eq!(tree.node_count(), 3);
        let page = SemanticPage::of(&tree.root().ops);
        let shifted = page.shifted(0, 77).unwrap();
        assert_eq!(ArtifactKey::of(&page, 0), ArtifactKey::of(&shifted, 77));
        pages.push(page);
        let facts = static_facts::run(tree.root(), tree.node_count(), &mut NoProvenance);
        for index in [1, 2] {
            let fact = facts
                .get(vize_l0::id::NodeId::from_index(index).unwrap())
                .unwrap();
            assert_eq!(fact.level, static_facts::StaticLevel::NotStatic);
            assert!(!fact.props_hoistable);
            assert!(!fact.nested_static);
            assert!(!fact.native_descendants);
        }
    }
    for (index, page) in pages.iter().enumerate() {
        for other in pages.iter().skip(index + 1) {
            assert_eq!(page.transport(), other.transport());
            assert_ne!(ArtifactKey::of(page, 0), ArtifactKey::of(other, 0));
        }
    }
}
