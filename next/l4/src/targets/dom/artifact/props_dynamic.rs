//! Dynamic prop name array emission shared by element and component calls.

use crate::targets::dom::artifact::buf::DomLinks;
use vize_shared_lib::String;

use super::EmitCx;

pub(super) fn emit_dynamic_props<L: DomLinks>(cx: &mut EmitCx<'_, L>, names: &[String]) {
    if names.is_empty() {
        return;
    }
    cx.buf.push(", [");
    for (i, name) in names.iter().enumerate() {
        if i > 0 {
            cx.buf.push(", ");
        }
        cx.push_quoted_name(name.as_str());
    }
    cx.buf.push("]");
}
