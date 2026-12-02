use super::*;
use vize_l2::{
    analysis::{static_facts, template_complexity},
    op::Namespace,
    provenance::NoProvenance,
};

#[test]
fn host_probe_keeps_strict_host_admission_and_authored_region_order() {
    let arena = Allocator::default();
    let source = "f(<a/>, <b/>)";
    let span = Span::new(0, u32::try_from(source.len()).unwrap());
    assert!(JsExpr::parse_in(&arena, source, span).is_err());
    let host = ExprRef::Js(JsExpr::parse_render_in(&arena, source, span).unwrap());
    let mut builder = Builder::new(&arena, source).unwrap();
    let mut reordered = None;
    let result = builder.render_slot_probe_once(host, span, |regions, _| {
        regions.region(at(source, "<b/>"), |_, _| {}).unwrap();
        reordered = regions.region(at(source, "<a/>"), |_, _| {}).err();
    });
    assert!(matches!(
        reordered,
        Some(vize_l2::artifact::L2TemplateError::InvalidRenderExpr { .. })
    ));
    assert!(matches!(
        result,
        Err(vize_l2::artifact::L2TemplateError::InvalidRenderExpr { .. })
    ));
    assert!(builder.finish().is_err());
}

fn capture<'a>(arena: &'a Allocator, probe: bool) -> L2Template<'a> {
    let source = "wrap(<a>{call(<b/>)}</a>)";
    let span = Span::new(0, u32::try_from(source.len()).unwrap());
    let outer = ExprRef::Js(JsExpr::parse_render_in(arena, source, span).unwrap());
    let inner = ExprRef::Js(
        JsExpr::parse_render_in(arena, "call(<b/>)", at(source, "call(<b/>)")).unwrap(),
    );
    let mut builder = Builder::new(arena, source).unwrap();
    let build = |regions: &mut vize_l2::artifact::RenderExprBuilder<'_, 'a>, _| {
        regions
            .region(at(source, "<a>{call(<b/>)}</a>"), |region, _| {
                region
                    .element(
                        "a",
                        Namespace::Html,
                        Vec::new_in(&arena),
                        at(source, "<a>{call(<b/>)}</a>"),
                        |region, _| {
                            region
                                .render_slot_probe_once(
                                    inner,
                                    at(source, "call(<b/>)"),
                                    |regions, _| {
                                        regions
                                            .region(at(source, "<b/>"), |region, _| {
                                                region
                                                    .element(
                                                        "b",
                                                        Namespace::Html,
                                                        Vec::new_in(&arena),
                                                        at(source, "<b/>"),
                                                        |_, _| {},
                                                    )
                                                    .unwrap();
                                            })
                                            .unwrap();
                                    },
                                )
                                .unwrap();
                        },
                    )
                    .unwrap();
            })
            .unwrap();
    };
    if probe {
        builder.render_slot_probe_once(outer, span, build).unwrap();
    } else {
        builder.region().render_expr(outer, span, build).unwrap();
    }
    builder.finish().unwrap()
}

#[test]
fn nested_host_probes_keep_owned_order_spans_and_every_lazy_barrier() {
    let arena = Allocator::default();
    let default = capture(&arena, false);
    let probe = capture(&arena, true);
    assert_eq!(probe.node_count(), 4);
    let mut events = std::vec::Vec::new();
    probe
        .visit_events(&mut |event| {
            if let NodeEvent::Enter {
                id, node, parent, ..
            } = event
            {
                events.push((id.index(), node.mnemonic(), parent.map(|id| id.index())));
            }
        })
        .unwrap();
    assert_eq!(
        events,
        [
            (0, "ui.render-slot-probe-once", None),
            (1, "ui.element", Some(0)),
            (2, "ui.render-slot-probe-once", Some(1)),
            (3, "ui.element", Some(2))
        ]
    );
    let facts = static_facts::run(probe.root(), probe.node_count(), &mut NoProvenance);
    for id in [1, 3] {
        let fact = facts
            .get(vize_l0::id::NodeId::from_index(id).unwrap())
            .unwrap();
        assert_eq!(fact.level, static_facts::StaticLevel::NotStatic);
        assert!(!fact.props_hoistable);
    }
    let mut parts = probe.into_parts();
    let mut walk = PageWalk::new();
    vize_l2::walk::visit_ops(&mut walk, &mut parts.root.ops, &mut |_, _| {});
    assert_eq!(walk.minted(), 4);
    let probe = L2Template::try_new(parts).unwrap();
    assert_eq!(
        template_complexity::run(probe.root(), probe.node_count()),
        template_complexity::run(default.root(), default.node_count())
    );
    let a = SemanticPage::of(&default.root().ops);
    let b = SemanticPage::of(&probe.root().ops);
    assert_eq!(a.transport(), b.transport());
    assert_eq!(a.transport().op_count(), 4);
    assert_ne!(ArtifactKey::of(&a, 0), ArtifactKey::of(&b, 0));
    let shifted = b.shifted(0, 40).unwrap();
    assert_eq!(ArtifactKey::of(&b, 0), ArtifactKey::of(&shifted, 40));
}
