//! The public raw packet projects explicit use policy onto its existing node.

use super::Walk;
use vize_l2::op::InterpolationOp;

impl Walk {
    pub(super) fn slot_probe(&mut self, probe: &InterpolationOp<'_>, parent: Option<u32>) {
        self.push(parent, "ui.jsx-child", probe.span, |node| {
            node.value = Some(probe.expression.source().to_owned());
        });
    }
}

#[cfg(test)]
mod tests {
    use super::Walk;
    use vize_l0::{Allocator, Span};
    use vize_l2::{
        artifact::Builder,
        expr::{ExprRef, JsExpr},
        op::Namespace,
    };

    #[test]
    fn scalar_probes_preserve_every_raw_packet_field() {
        let arena = Allocator::default();
        let span = Span::new(0, 5);
        let value = ExprRef::Js(JsExpr::parse_in(&arena, "value", span).unwrap());
        let mut packets = Vec::new();
        for kind in 0..3 {
            let mut builder = Builder::new(&arena, "value").unwrap();
            match kind {
                0 => builder.child_value(value, span).unwrap(),
                1 => builder.slot_probe_late(value, span).unwrap(),
                2 => builder.slot_probe_once(value, span).unwrap(),
                _ => panic!("fixture kind"),
            };
            let tree = builder.finish().unwrap();
            let mut walk = Walk::default();
            walk.region(tree.root(), None);
            assert_eq!(walk.nodes.len(), 1);
            assert_eq!(walk.nodes.first().unwrap().kind, "ui.jsx-child");
            packets.push(walk.nodes);
        }
        for pair in packets.windows(2) {
            assert_eq!(pair.first(), pair.get(1));
        }
    }

    #[test]
    fn host_probe_preserves_the_complete_raw_host_packet_and_owned_region() {
        let arena = Allocator::default();
        let source = "f(<a/>)";
        let whole = Span::new(0, 7);
        let host = ExprRef::Js(JsExpr::parse_render_in(&arena, source, whole).unwrap());
        let mut packets = Vec::new();
        for probe in [false, true] {
            let mut builder = Builder::new(&arena, source).unwrap();
            let regions = |regions: &mut vize_l2::artifact::RenderExprBuilder<'_, '_>, _| {
                regions
                    .region(Span::new(2, 6), |region, _| {
                        region
                            .element(
                                "a",
                                Namespace::Html,
                                vize_l0::Vec::new_in(&&arena),
                                Span::new(2, 6),
                                |_, _| {},
                            )
                            .unwrap();
                    })
                    .unwrap();
            };
            if probe {
                builder
                    .render_slot_probe_once(host, whole, regions)
                    .unwrap();
            } else {
                builder.region().render_expr(host, whole, regions).unwrap();
            }
            let tree = builder.finish().unwrap();
            let mut walk = Walk::default();
            walk.region(tree.root(), None);
            assert_eq!(
                walk.nodes
                    .iter()
                    .map(|node| (node.id, node.parent, node.kind))
                    .collect::<Vec<_>>(),
                [(0, None, "ui.render-expr"), (1, Some(0), "ui.element")]
            );
            packets.push(walk.nodes);
        }
        assert_eq!(packets.first(), packets.get(1));
    }
}
