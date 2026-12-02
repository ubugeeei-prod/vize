use super::*;

#[test]
fn callee_components_and_descendants_retain_the_lazy_host_barrier() {
    let arena = Allocator::default();
    let source = "f(<A><i/></A>)";
    let root = at(source, "<A><i/></A>");
    let value = expression(&arena, source, "A");
    let child = Op::Element(Box::new_in(
        vize_l2::op::ElementOp {
            tag: "i",
            namespace: vize_l2::op::Namespace::Html,
            attributes: Vec::new_in(&&arena),
            bindings: Vec::new_in(&&arena),
            children: Region {
                ops: Vec::new_in(&&arena),
            },
            span: at(source, "<i/>"),
        },
        &&arena,
    ));
    let owner = Op::Component(Box::new_in(
        ComponentOp {
            callee: direct(&arena, value),
            attributes: Vec::new_in(&&arena),
            bindings: Vec::new_in(&&arena),
            children: Region {
                ops: Vec::from_iter_in([child], &&arena),
            },
            span: root,
        },
        &&arena,
    ));
    let host = JsExpr::parse_render_in(&arena, source, whole(source)).unwrap();
    let tree = L2Template::try_new(L2TemplateParts::new(
        source,
        Region {
            ops: Vec::from_iter_in(
                [Op::RenderExpr(Box::new_in(
                    RenderExprOp {
                        expression: ExprRef::Js(host),
                        span: whole(source),
                        regions: Vec::from_iter_in(
                            [RenderExprRegion {
                                span: root,
                                region: Region {
                                    ops: Vec::from_iter_in([owner], &&arena),
                                },
                            }],
                            &&arena,
                        ),
                    },
                    &&arena,
                ))],
                &&arena,
            ),
        },
    ))
    .unwrap();
    assert_eq!(tree.node_count(), 4);
    let facts = vize_l2::analysis::static_facts::run(
        tree.root(),
        tree.node_count(),
        &mut vize_l2::provenance::NoProvenance,
    );
    for id in [1, 3] {
        let fact = facts
            .get(vize_l0::id::NodeId::from_index(id).unwrap())
            .unwrap();
        assert_eq!(
            fact.level,
            vize_l2::analysis::static_facts::StaticLevel::NotStatic
        );
        assert!(!fact.props_hoistable);
    }
}

#[test]
fn only_the_selected_binding_is_excluded_from_component_props() {
    let arena = Allocator::default();
    let source = "Chosen 1";
    let target = expression(&arena, source, "Chosen");
    let constant = expression(&arena, source, "1");
    for (index, expected) in [(0, true), (1, false)] {
        let bindings = Vec::from_iter_in(
            [binding(&arena, target), binding(&arena, constant)],
            &&arena,
        );
        let selection = FrameworkSelection::binding(&bindings, index).unwrap();
        let tree = L2Template::try_new(L2TemplateParts::new(
            source,
            Region {
                ops: Vec::from_iter_in(
                    [component(
                        &arena,
                        ComponentCallee::FrameworkSelection(selection),
                        bindings,
                        whole(source),
                    )],
                    &&arena,
                ),
            },
        ))
        .unwrap();
        let facts = vize_l2::analysis::static_facts::run(
            tree.root(),
            tree.node_count(),
            &mut vize_l2::provenance::NoProvenance,
        );
        let fact = facts.get(vize_l0::id::NodeId::FIRST).unwrap();
        assert_eq!(fact.props_hoistable, expected);
        assert_eq!(
            fact.level,
            vize_l2::analysis::static_facts::StaticLevel::NotStatic
        );
    }
}

#[test]
fn callee_and_authored_prop_decisions_keep_their_distinct_dense_ids() {
    let arena = Allocator::default();
    let source = "<f a=\"x ? A : B\" is=\"p ? X : Y\"/>";
    let target = expression(&arena, source, "x ? A : B");
    let prop = expression(&arena, source, "p ? X : Y");
    let mut builder = Builder::new(&arena, source).unwrap();
    builder
        .component_callee(
            direct(&arena, target),
            Vec::new_in(&&arena),
            whole(source),
            |region, _| {
                region
                    .bind("is", at(source, "is"), prop, at(source, "is=\"p ? X : Y\""))
                    .unwrap();
            },
        )
        .unwrap();
    let tree = builder.finish().unwrap();
    let complexity = vize_l2::analysis::template_complexity::run(tree.root(), tree.node_count());
    assert_eq!(
        complexity
            .contributions
            .iter()
            .map(|row| (row.op.unwrap().index(), row.cyclomatic))
            .collect::<std::vec::Vec<_>>(),
        [(1, 1), (2, 1)]
    );
    let facts = vize_l2::analysis::static_facts::run(
        tree.root(),
        tree.node_count(),
        &mut vize_l2::provenance::NoProvenance,
    );
    assert_eq!(
        facts.get(vize_l0::id::NodeId::FIRST).unwrap().level,
        vize_l2::analysis::static_facts::StaticLevel::NotStatic
    );
    #[cfg(feature = "composed-template-analysis")]
    {
        let composed = vize_l2::analysis::template::run(
            tree.root(),
            tree.node_count(),
            &mut vize_l2::provenance::NoProvenance,
            &mut vize_l0::pass::NoRemarks,
        );
        assert_eq!(composed.complexity, complexity);
        assert_eq!(
            composed.static_facts.sorted_entries(),
            facts.sorted_entries()
        );
    }
}
