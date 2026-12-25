//! Dynamic directive argument consumption in the existing DOM emit walk.

use crate::targets::dom::artifact::buf::DomLinks;
use vize_ir_l2::expr::{ExprRef, JsExpr};
use vize_shared_lib::{String, cstr};

use super::{EmitCx, EmitError, prefix};

impl<L: DomLinks> EmitCx<'_, L> {
    /// `emit_dynamic_directive_arg` under `prefix_identifiers`.
    pub(super) fn prefixed_dynamic_arg(&self, js: &JsExpr<'_>) -> Result<String, EmitError> {
        if !self.scope.is_script_setup() {
            return Ok(prefix::prefix_dynamic_arg(&self.scope, js));
        }
        if let Some(local) = js.source.strip_prefix("_ctx.")
            && self.scope.is_slot_param(local)
        {
            return Ok(String::from(local));
        }
        if self.scope.is_slot_param(js.source) {
            return Ok(String::from(js.source));
        }
        let text = self.prefixed_trimmed_expr(&ExprRef::Js(js), prefix::Site::Expression)?;
        Ok(if js.source.starts_with('`') {
            cstr!("({})", text.as_str())
        } else {
            text
        })
    }

    /// Whether [`Self::prefixed_dynamic_arg`] writes `js` as an expression,
    /// which the compatibility codegen links, rather than a bare slot name.
    pub(super) fn dynamic_arg_is_expression(&self, js: &JsExpr<'_>) -> bool {
        self.scope.is_script_setup()
            && !js
                .source
                .strip_prefix("_ctx.")
                .is_some_and(|local| self.scope.is_slot_param(local))
            && !self.scope.is_slot_param(js.source)
    }
}
