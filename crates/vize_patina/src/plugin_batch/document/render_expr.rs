//! A host retains one dynamic plugin node and owns every lazy region node.

use super::Walk;
use vize_l2::op::RenderExprOp;

impl Walk {
    pub(super) fn render_expr(&mut self, host: &RenderExprOp<'_>, parent: Option<u32>) {
        let at = self.push(parent, "ui.render-expr", host.span, |node| {
            node.value = Some(host.expression.source().to_owned());
        }) as u32;
        for region in &host.regions {
            self.region(&region.region, Some(at));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::Walk;
    use vize_l0::{Allocator, Span};
    use vize_l2::{
        artifact::Builder,
        expr::{ExprRef, JsExpr},
    };

    #[test]
    fn dynamic_host_keeps_page_ids_parentage_and_exact_source() {
        let arena = Allocator::default();
        let source = "f(<A/>, <B/>)";
        let whole = Span::new(0, source.len() as u32);
        let host = ExprRef::Js(JsExpr::parse_render_in(&arena, source, whole).unwrap());
        let mut builder = Builder::new(&arena, source).unwrap();
        builder
            .region()
            .render_expr(host, whole, |regions, _| {
                for span in [Span::new(2, 6), Span::new(8, 12)] {
                    regions
                        .region(span, |children, _| {
                            children.text("region", span).unwrap();
                        })
                        .unwrap();
                }
            })
            .unwrap();
        let artifact = builder.finish().unwrap();
        let mut walk = Walk::default();
        walk.region(artifact.root(), None);
        assert_eq!(
            walk.nodes
                .iter()
                .map(|node| (node.id, node.parent, node.kind))
                .collect::<Vec<_>>(),
            [
                (0, None, "ui.render-expr"),
                (1, Some(0), "ui.text"),
                (2, Some(0), "ui.text")
            ]
        );
        assert_eq!(walk.nodes[0].value.as_deref(), Some(source));
        assert_eq!((walk.nodes[0].start, walk.nodes[0].end), (0, whole.end));
        assert_eq!((walk.nodes[1].start, walk.nodes[1].end), (2, 6));
        assert_eq!((walk.nodes[2].start, walk.nodes[2].end), (8, 12));
        assert!(walk.nodes.iter().all(|node| node.alias.is_none()));
    }
}
