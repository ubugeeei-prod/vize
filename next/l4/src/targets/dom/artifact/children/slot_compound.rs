use crate::targets::dom::artifact::buf::DomLinks;
use vize_shared_lib::Span;

use vize_ir_l2::analysis::text_facts::TextPart;

use super::{EmitCx, EmitError, Reason, emit_compound_parts};
use crate::targets::dom::artifact::buf::Buf;
use crate::targets::dom::artifact::prefix::Site;

pub(in crate::targets::dom::artifact) fn emit_slot_compound_parts<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    parts: &[TextPart],
    span: Span,
) -> Result<(), EmitError> {
    if parts.is_empty() {
        return Err(EmitError::unsupported_at(Reason::EmptyCompoundText, span));
    }
    cx.buf.use_create_text();
    cx.buf.push(Buf::create_text_alias());
    cx.buf.push("(");
    emit_compound_parts(cx, parts, span, Site::SlotText)?;
    if parts.iter().any(|part| part.dynamic) {
        cx.buf.push(", 1 /* TEXT */");
    }
    cx.buf.push(")");
    Ok(())
}
