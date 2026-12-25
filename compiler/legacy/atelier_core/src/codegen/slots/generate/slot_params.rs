use vize_shared_lib::{String, strip_ctx_prefix_for_locals};

use super::CodegenContext;

pub(super) fn strip_ctx_prefix_for_slot_params(ctx: &CodegenContext, content: &str) -> String {
    if !ctx.has_slot_params() {
        return String::from(content);
    }
    strip_ctx_prefix_for_locals(content, |name| ctx.is_slot_param(name))
}
