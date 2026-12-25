//! Keep a dotted tag's prop contract local to its branch.
use super::{ComponentUsage, String, append};

/// A dotted tag can name a member of just one arm of a union. Only a
/// guard mentioning its root can narrow that lookup.
pub(in crate::virtual_ts::scope) fn component_member_guard(usage: &ComponentUsage) -> Option<&str> {
    let guard = usage.vif_guard.as_ref()?.as_str();
    let root = crate::virtual_ts::component_reference::dotted_component_root(usage.name.as_str())?;
    vize_semantic::drawer::extract_identifiers_oxc(guard)
        .iter()
        .any(|name| name.as_str() == root)
        .then_some(guard)
}

pub(super) fn capture(
    ts: &mut crate::virtual_ts::TextBuf,
    usage: &ComponentUsage,
    idx: usize,
    component_ref: String,
) -> String {
    // A type query on the original path would read the unguarded union.
    // Capture the value in the same branch as the authored tag instead.
    if let Some(guard) = component_member_guard(usage) {
        let alias = vize_carton::cstr!("__vize_guarded_component_{idx}");
        append!(*ts, "  const {alias} = (() => {{\n");
        super::super::vif_guard::append_ignored_vif_guard_open(
            ts,
            "    ",
            guard,
            "Component inference",
        );
        append!(
            *ts,
            "      return {component_ref};\n    }}\n    return undefined as never;\n  }})();\n"
        );
        alias
    } else {
        component_ref
    }
}
