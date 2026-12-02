//! Host-owned implicit slots use ordinary functions and object spread semantics.
use super::super::{EmitCx, EmitError, UnsupportedReason, buf::DomLinks, js::RawJs};
use vize_l2::{
    analysis::slot_facts::{SlotAnalysis, SlotCarrier, SlotName, SlotParams},
    op::{Op, Region, render_expr::RetainedSlotRole},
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
    let mut remaining = children.ops.as_slice();
    while let Some((first, tail)) = remaining.split_first() {
        if !super::super::annotations::skip(cx, first) {
            break;
        }
        remaining = tail;
    }
    let mut comma = match remaining {
        [Op::DefaultSlotValue(value), tail @ ..] => {
            let _id = cx.walk.mint();
            cx.buf.push("default: ");
            super::emit_retained(cx, value, RetainedSlotRole::DefaultValue)?;
            remaining = tail;
            true
        }
        [Op::SlotObjectProperties(_), ..] => false,
        _ => {
            cx.buf.push("default: () => ");
            let consumed = super::children::emit_slot_prefix(cx, remaining)?;
            remaining = &remaining[consumed..];
            true
        }
    };
    for op in remaining {
        if super::super::annotations::skip(cx, op) {
            continue;
        }
        let Op::SlotObjectProperties(value) = op else {
            return Err(EmitError::unsupported_op(
                UnsupportedReason::RenderExpressionContract,
                op,
            ));
        };
        if comma {
            cx.buf.push(",");
            cx.buf.newline();
        }
        let _id = cx.walk.mint();
        super::emit_retained(cx, value, RetainedSlotRole::ObjectProperties)?;
        comma = true;
    }
    if let Some(spread) = spread {
        if comma {
            cx.buf.push(",");
            cx.buf.newline();
        }
        cx.buf.push("...");
        cx.buf.push(spread.as_str());
    }
    cx.buf.deindent();
    cx.buf.newline();
    cx.buf.push("}");
    Ok(())
}
