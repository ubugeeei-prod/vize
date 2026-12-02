//! Explicit ordinary value uses, with one existing-size operand attachment.

use super::{Builder, L2TemplateError, check};
use crate::{
    artifact::OpFamily,
    expr::ExprRef,
    op::{InterpolationOp, Op},
};
use vize_l0::{Box, Span, id::NodeId};

enum Use {
    Child,
    ProbeLate,
    ProbeOnce,
}

impl<'a> Builder<'a> {
    /// Normalize an ordinary child, without a slots-object probe.
    pub fn child_value(
        &mut self,
        expression: ExprRef<'a>,
        span: Span,
    ) -> Result<NodeId, L2TemplateError> {
        self.child_use(expression, span, Use::Child)
    }
    /// Probe now and preserve later authored reads of the same operand.
    pub fn slot_probe_late(
        &mut self,
        expression: ExprRef<'a>,
        span: Span,
    ) -> Result<NodeId, L2TemplateError> {
        self.child_use(expression, span, Use::ProbeLate)
    }
    /// Evaluate the authored operand once after props and probe that result.
    pub fn slot_probe_once(
        &mut self,
        expression: ExprRef<'a>,
        span: Span,
    ) -> Result<NodeId, L2TemplateError> {
        self.child_use(expression, span, Use::ProbeOnce)
    }
    fn child_use(
        &mut self,
        expression: ExprRef<'a>,
        span: Span,
        usage: Use,
    ) -> Result<NodeId, L2TemplateError> {
        let id = self.prepare(span)?;
        check::expression(self.parts.source, id, expression, span)?;
        self.mint();
        self.parts.features = self.parts.features.observing(OpFamily::ChildValue);
        let payload = Box::new_in(
            InterpolationOp {
                expression,
                raw_html: false,
                span,
            },
            &self.allocator,
        );
        self.push(match usage {
            Use::Child => Op::ChildValue(payload),
            Use::ProbeLate => Op::SlotProbeLate(payload),
            Use::ProbeOnce => Op::SlotProbeOnce(payload),
        });
        Ok(id)
    }
}
