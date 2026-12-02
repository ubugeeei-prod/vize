//! A lazy host has no SSR string-plan realization; retain a typed refusal.

use super::{Cx, SsrStringPlanError, SsrStringPlanErrorKind};
use vize_l2::op::RenderExprOp;

impl<'r, 'a> Cx<'_, 'r, 'a> {
    pub(super) fn refuse_render_expr(&mut self, host: &'r RenderExprOp<'a>) {
        let (_, fact) = self.consume_fact(host.span);
        self.errors.push(SsrStringPlanError {
            kind: SsrStringPlanErrorKind::UnsupportedRenderExpression,
            fact_index: fact,
            expected_span: host.span,
            actual_span: Some(host.span),
        });
        // Consume every owned region's facts even on refusal. The error bars
        // emission of the resulting plan; no host is turned into text or empty.
        for region in &host.regions {
            self.lower_region(&region.region);
        }
    }
}

impl SsrStringPlanErrorKind {
    /// The exact unsupported operation, when this is a lazy-host refusal.
    pub const fn unsupported_operation(self) -> Option<&'static str> {
        match self {
            Self::UnsupportedRenderExpression => Some("ui.render-expr"),
            Self::MissingPartitionFact
            | Self::PartitionSpanMismatch
            | Self::ExtraPartitionFact
            | Self::UnsupportedOriginalFor
            | Self::UnsupportedClientChildValue
            | Self::UnsupportedHostFor => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::super::{SsrStringPlanErrorKind, lower_l2_to_string_plan};
    use vize_l0::{Allocator, Span};
    use vize_l2::{
        artifact::Builder,
        expr::{ExprRef, JsExpr},
    };

    #[test]
    fn lazy_host_refuses_with_exact_span_without_losing_partition_accounting() {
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
                            children.text("lazy", span).unwrap();
                        })
                        .unwrap();
                }
            })
            .unwrap();
        let artifact = builder.finish().unwrap();
        let l3 = vize_l2_to_l3::lower(&arena, artifact.root());
        let lowered = lower_l2_to_string_plan(&arena, artifact.root(), &l3.partition);
        assert_eq!(lowered.errors.len(), 1, "{:?}", lowered.errors);
        let error = &lowered.errors[0];
        assert_eq!(
            error.kind,
            SsrStringPlanErrorKind::UnsupportedRenderExpression
        );
        assert_eq!(error.kind.unsupported_operation(), Some("ui.render-expr"));
        assert_eq!(
            (error.fact_index, error.expected_span, error.actual_span),
            (0, whole, Some(whole))
        );
    }
}
