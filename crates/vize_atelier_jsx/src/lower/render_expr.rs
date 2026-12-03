//! Retire only the old callback-shape refusal after authoritative L2 admission.

use vize_l2::op::Op;
use vize_l2::walk::{NodeRef, PageWalk, visit_nodes};

use super::{Lowerer, control_flow::MAP_CALLBACK_SHAPE};
use crate::l2::JsxL2Root;

impl Lowerer<'_, '_, '_> {
    pub(crate) fn accept_render_expression_syntax(&mut self, root: &JsxL2Root<'_>) {
        if !root.native || !root.features.has_render_exprs() {
            return;
        }
        self.diagnostics.retain(|diagnostic| {
            if diagnostic.message != MAP_CALLBACK_SHAPE {
                return true;
            }
            let mut admitted = false;
            let _ = visit_nodes(&mut PageWalk::new(), &root.root.ops, &mut |_, node| {
                if let NodeRef::Op(Op::RenderExpr(host)) = node {
                    admitted |=
                        host.span.start <= diagnostic.start && diagnostic.end <= host.span.end;
                }
            });
            !admitted
        });
    }
}
