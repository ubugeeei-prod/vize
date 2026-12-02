//! Index original host syntax and each lazy region without reparsing.

use super::Retained;
use vize_carton::Vec;
use vize_l2::op::{Region, RenderExprOp};

impl<'s, 'a> Retained<'s, 'a> {
    // The temporary traversal stack may borrow the output allocator for a
    // shorter time; its entries must not tie source lifetime `'s` to `'a`.
    pub(super) fn render_expr<'pending>(
        &mut self,
        host: &'s RenderExprOp<'s>,
        pending: &mut Vec<'pending, &'s Region<'s>>,
    ) {
        self.insert(host.expression, false);
        pending.extend(host.regions.iter().map(|region| &region.region));
    }
}

#[cfg(test)]
mod tests {
    use super::Retained;
    use vize_l0::{Allocator, Span};
    use vize_l2::{
        artifact::Builder,
        expr::{ExprRef, JsExpr},
        op::Region,
    };

    // This API law deliberately requires no relationship between the output
    // allocator borrow and the shorter source/AST borrow.
    fn independent_borrows<'source, 'output>(
        output: &'output Allocator,
        root: &'source Region<'source>,
    ) -> Retained<'source, 'output> {
        Retained::collect(output, root)
    }

    fn at(source: &str, text: &str) -> Span {
        let start = source.find(text).unwrap() as u32;
        Span::new(start, start + text.len() as u32)
    }

    #[test]
    fn host_and_lazy_region_asts_retain_source_identity_with_independent_output_storage() {
        let output = Allocator::default();
        {
            let source_arena = Allocator::default();
            let source = "f(<a>{left}</a>, <b>{right}</b>)";
            let whole = Span::new(0, source.len() as u32);
            let host = JsExpr::parse_render_in(&source_arena, source, whole).unwrap();
            let mut builder = Builder::new(&source_arena, source).unwrap();
            builder
                .region()
                .render_expr(ExprRef::Js(host), whole, |regions, _| {
                    for (root, value) in [("<a>{left}</a>", "left"), ("<b>{right}</b>", "right")] {
                        regions
                            .region(at(source, root), |children, _| {
                                let value =
                                    JsExpr::parse_in(&source_arena, value, at(source, value))
                                        .unwrap();
                                children
                                    .child_value(ExprRef::Js(value), value.span)
                                    .unwrap();
                            })
                            .unwrap();
                    }
                })
                .unwrap();
            let artifact = builder.finish().unwrap();
            let retained = independent_borrows(&output, artifact.root());
            assert!(core::ptr::eq(
                *retained.source.get(&(whole.start, whole.end)).unwrap(),
                host
            ));
            let mut rows: std::vec::Vec<_> = retained
                .source
                .values()
                .map(|js| (js.span.start, js.source))
                .collect();
            rows.sort_unstable();
            assert_eq!(
                rows.iter()
                    .map(|(_, text)| *text)
                    .collect::<std::vec::Vec<_>>(),
                [source, "left", "right"]
            );
        }
        // The source artifact and collection are gone; the independent output
        // arena remains usable rather than being forced into their lifetime.
        assert_eq!(output.alloc_str("later"), "later");
    }
    #[test]
    fn zero_root_slot_hosts_keep_the_actual_ast_without_reparsing_or_admission() {
        let output = Allocator::default();
        for (source, object) in [
            ("() => value", false),
            ("{ get head() { return value; } }", true),
        ] {
            let source_arena = Allocator::default();
            let whole = Span::new(0, source.len() as u32);
            let host = JsExpr::parse_render_in(&source_arena, source, whole).unwrap();
            let mut builder = Builder::new(&source_arena, source).unwrap();
            if object {
                builder
                    .slot_object_properties(ExprRef::Js(host), whole, |_, _| {})
                    .unwrap();
            } else {
                builder
                    .default_slot_value(ExprRef::Js(host), whole, |_, _| {})
                    .unwrap();
            }
            let artifact = builder.finish().unwrap();
            let retained = independent_borrows(&output, artifact.root());
            assert_eq!(retained.source.len(), 1);
            assert!(core::ptr::eq(
                *retained.source.get(&(whole.start, whole.end)).unwrap(),
                host
            ));
        }
        assert_eq!(output.alloc_str("after sources"), "after sources");
    }
}
