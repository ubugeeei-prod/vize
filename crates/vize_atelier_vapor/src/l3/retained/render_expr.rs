//! Index original host syntax and each lazy region without reparsing.

use super::Retained;
use vize_carton::Vec;
use vize_l2::op::{Region, RenderExprOp};

impl<'s, 'a> Retained<'s, 'a> {
    pub(super) fn render_expr(
        &mut self,
        host: &'s RenderExprOp<'s>,
        pending: &mut Vec<'a, &'s Region<'s>>,
    ) {
        self.insert(host.expression, false);
        pending.extend(host.regions.iter().map(|region| &region.region));
    }
}
