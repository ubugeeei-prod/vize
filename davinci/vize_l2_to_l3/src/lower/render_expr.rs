//! Lazy host-expression containment and isolated region effect ordering.
use super::Cx;
use crate::PartitionKind;
use vize_l2::op as l2;
use vize_l3::op::{OpId, OpKind, Region, RegionId};

impl Cx<'_> {
    pub(super) fn lower_render_expr(
        &mut self,
        expression: &l2::RenderExprOp<'_>,
        target_region: RegionId,
    ) -> OpId {
        let id = self.push_op(
            OpKind::RenderExpr,
            target_region,
            expression.span,
            PartitionKind::Dynamic,
        );
        self.capture_child_value(id, expression.expression);
        // Each region runs only where its original host syntax invokes it.
        // No ordering edge may force two lazy roots to run together, or make
        // later siblings depend on an unselected region's final effect.
        let host_effect = self.last_effectful;
        for lazy in &expression.regions {
            self.last_effectful = None;
            let region = self.mint_region();
            self.l3ir
                .push_region(Region::child(region, target_region, id, lazy.span));
            self.lower_ops(&lazy.region, region, PartitionKind::Dynamic);
        }
        self.last_effectful = host_effect;
        id
    }
}
