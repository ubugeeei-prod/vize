//! Vue 2 pipe-filter asset resolution.

use crate::targets::dom::artifact::buf::DomLinks;
use vize_shared_lib::String;

use super::EmitCx;
use super::buf::Buf;
use vize_ir_l2::op::vue::asset_identifier;

pub(super) fn emit_resolves<L: DomLinks>(cx: &mut EmitCx<'_, L>, names: &[String]) {
    cx.buf.use_resolve_filter();
    for name in names {
        cx.buf.push("const ");
        cx.buf
            .push(asset_identifier("filter", name.as_str()).as_str());
        cx.buf.push(" = ");
        cx.buf.push(Buf::resolve_filter_alias());
        cx.buf.push("(\"");
        cx.buf.push(name.as_str());
        cx.buf.push("\")");
        cx.buf.newline();
    }
}
