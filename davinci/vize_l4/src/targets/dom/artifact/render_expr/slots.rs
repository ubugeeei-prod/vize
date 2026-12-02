//! Host-owned implicit slots use ordinary functions and object spread semantics.
use super::super::{EmitCx, EmitError, UnsupportedReason, buf::DomLinks, js::RawJs};
use vize_l2::{
    analysis::slot_facts::{SlotAnalysis, SlotCarrier, SlotName, SlotParams},
    op::Region,
};

pub(in crate::targets::dom::artifact) fn emit<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    children: &Region<'_>,
    facts: &SlotAnalysis,
    spread: Option<&RawJs<'_>>,
) -> Result<(), EmitError> {
    if facts.groups.len() > 1 || facts.groups.iter().any(|group| {
        !matches!(group.carrier, SlotCarrier::Implicit)
            || !matches!(&group.name, SlotName::Static { text, .. } if text.as_str() == "default")
            || !matches!(&group.params, SlotParams::Absent)
    }) {
        return Err(EmitError::unsupported(
            UnsupportedReason::RenderExpressionBinding,
        ));
    }
    emit_plain(cx, children, spread)
}

pub(in crate::targets::dom::artifact) fn emit_plain<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    children: &Region<'_>,
    spread: Option<&RawJs<'_>>,
) -> Result<(), EmitError> {
    if children.ops.is_empty() {
        cx.buf.push(spread.map_or("null", RawJs::as_str));
        return Ok(());
    }
    cx.buf.push("{");
    cx.buf.indent();
    cx.buf.newline();
    cx.buf.push("default: () => ");
    super::children::emit(cx, children)?;
    if let Some(spread) = spread {
        cx.buf.push(",");
        cx.buf.newline();
        cx.buf.push("...");
        cx.buf.push(spread.as_str());
    }
    cx.buf.deindent();
    cx.buf.newline();
    cx.buf.push("}");
    Ok(())
}
