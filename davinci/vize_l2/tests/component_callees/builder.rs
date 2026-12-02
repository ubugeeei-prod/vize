use super::*;

#[test]
fn direct_value_is_one_attachment_before_independent_authored_is_prop() {
    let arena = Allocator::default();
    let source = "<Chosen is=\"Prop\">x</Chosen>";
    let target = expression(&arena, source, "Chosen");
    let prop = expression(&arena, source, "Prop");
    let mut builder = Builder::new(&arena, source).unwrap();
    builder
        .component_callee(
            direct(&arena, target),
            Vec::new_in(&&arena),
            whole(source),
            |region, owner| {
                assert_eq!(owner.index(), 0);
                assert_eq!(
                    region
                        .bind("is", at(source, "is"), prop, at(source, "is=\"Prop\""))
                        .unwrap()
                        .index(),
                    2
                );
                assert_eq!(region.text("x", at(source, "x")).unwrap().index(), 3);
            },
        )
        .unwrap();
    let tree = builder.finish().unwrap();
    assert_eq!(tree.node_count(), 4);
    let mut events = std::vec::Vec::new();
    let mut operands = std::vec::Vec::new();
    tree.visit_events(&mut |event| {
        if let NodeEvent::Enter {
            id, node, parent, ..
        } = event
        {
            events.push((id.index(), node.mnemonic(), parent.map(|p| p.index())));
            node.for_each_expression(&mut |value| operands.push((id.index(), value.span())));
        }
    })
    .unwrap();
    assert_eq!(
        events,
        [
            (0, "ui.component", None),
            (1, "ui.callee", Some(0)),
            (2, "ui.bind", Some(0)),
            (3, "ui.text", Some(0))
        ]
    );
    assert_eq!(operands, [(1, target.span()), (2, prop.span())]);
    let mut preorder = std::vec::Vec::new();
    tree.visit_markup_preorder(&mut |id, node| preorder.push((id.index(), node.mnemonic())))
        .unwrap();
    assert_eq!(
        preorder,
        [
            (0, "ui.component"),
            (1, "ui.callee"),
            (2, "ui.bind"),
            (3, "ui.text")
        ]
    );
    let mut walk = PageWalk::new();
    let mut raw = tree.into_parts();
    let mut ids = std::vec::Vec::new();
    vize_l2::walk::visit_ops(&mut walk, &mut raw.root.ops, &mut |id, _| {
        ids.push(id.unwrap().index())
    });
    assert_eq!(ids, [0, 3]);
    assert_eq!(walk.minted(), 4);
    assert_eq!(L2Template::try_new(raw).unwrap().node_count(), 4);
}

#[test]
fn framework_binding_keeps_its_actual_later_slot_and_all_authored_payloads() {
    let arena = Allocator::default();
    let source = "<component :is=\"Prop\" :is=\"Chosen\"/>";
    let prop = expression(&arena, source, "Prop");
    let target = expression(&arena, source, "Chosen");
    let first = at(source, ":is=\"Prop\"");
    let second = at(source, ":is=\"Chosen\"");
    let mut builder = Builder::new(&arena, source).unwrap();
    builder
        .component_framework_binding(1, Vec::new_in(&&arena), whole(source), |region, _| {
            assert_eq!(
                region
                    .bind(
                        "is",
                        Span::new(first.start + 1, first.start + 3),
                        prop,
                        first
                    )
                    .unwrap()
                    .index(),
                1
            );
            assert_eq!(
                region
                    .bind(
                        "is",
                        Span::new(second.start + 1, second.start + 3),
                        target,
                        second
                    )
                    .unwrap()
                    .index(),
                2
            );
        })
        .unwrap();
    let tree = builder.finish().unwrap();
    assert_eq!(tree.node_count(), 3);
    let view = tree
        .callee_root()
        .root()
        .ops()
        .next()
        .unwrap()
        .component()
        .unwrap();
    let selected = view.binding().unwrap().unwrap();
    assert!(selected.matches_binding(view.owner().bindings.get(1).unwrap()));
    assert!(!selected.matches_binding(view.owner().bindings.first().unwrap()));
    assert_eq!(view.owner().bindings.len(), 2);
    assert_eq!(
        selected.value_binding().unwrap().value.unwrap().span(),
        target.span()
    );
    assert!(view.direct_value().is_none());
    assert!(view.attribute().unwrap().is_none());
    let props = vize_l2::analysis::static_facts::run(
        tree.root(),
        tree.node_count(),
        &mut vize_l2::provenance::NoProvenance,
    );
    assert!(
        !props
            .get(vize_l0::id::NodeId::FIRST)
            .unwrap()
            .props_hoistable
    );
    assert_eq!(
        L2Template::try_new(tree.into_parts()).unwrap().node_count(),
        3
    );
}

#[test]
fn bare_attribute_selector_adds_no_node_and_borrows_only_its_current_slot() {
    let arena = Allocator::default();
    let source = "<component first second/>";
    let attributes = Vec::from_iter_in(
        [
            Attribute {
                name: "first",
                value: None,
                span: at(source, "first"),
            },
            Attribute {
                name: "second",
                value: None,
                span: at(source, "second"),
            },
        ],
        &&arena,
    );
    let address = attributes.as_ptr();
    let selector = FrameworkSelection::attribute(&attributes, 0).unwrap();
    let mut builder = Builder::new(&arena, source).unwrap();
    builder
        .component_callee(
            ComponentCallee::FrameworkSelection(selector),
            attributes,
            whole(source),
            |_, _| {},
        )
        .unwrap();
    let tree = builder.finish().unwrap();
    assert_eq!(tree.node_count(), 1);
    let view = tree
        .callee_root()
        .root()
        .ops()
        .next()
        .unwrap()
        .component()
        .unwrap();
    assert_eq!(view.owner().attributes.as_ptr(), address);
    let selected = view.attribute().unwrap().unwrap();
    assert_eq!(selected.attribute().value, None);
    assert!(selected.matches_attribute(view.owner().attributes.first().unwrap()));
    assert!(!selected.matches_attribute(view.owner().attributes.get(1).unwrap()));
    assert!(view.binding().unwrap().is_none());
}
