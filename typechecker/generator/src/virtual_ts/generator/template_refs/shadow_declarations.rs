//! Captures and lexical shadow declarations with their navigation links.

use crate::virtual_ts::{VizeSemanticLink, VizeSemanticLinkKind};
use std::ops::Range;
use vize_shared_lib::{FxHashMap, String, append};

pub(super) fn record_typeof_capture(
    ts: &mut crate::virtual_ts::TextBuf,
    name: &str,
    captures: &mut FxHashMap<String, Range<usize>>,
    helper_prefix: &str,
) {
    append!(*ts, "  type {helper_prefix}_{name} = typeof ");
    let start = ts.len();
    append!(*ts, "{name};\n");
    captures.insert(String::from(name), start..start + name.len());
}

pub(super) fn record_template_shadow(
    ts: &mut crate::virtual_ts::TextBuf,
    name: &str,
    type_prefix: &str,
    type_suffix: &str,
    stable: bool,
    captures: &FxHashMap<String, Range<usize>>,
    semantic_links: &mut Vec<VizeSemanticLink>,
) {
    ts.push_str(if stable { "    const " } else { "    var " });
    let start = ts.len();
    append!(
        *ts,
        "{name}: {type_prefix}{name}{type_suffix} = (void 0) as any;\n"
    );
    if let Some(source_range) = captures.get(name) {
        semantic_links.push(VizeSemanticLink {
            source_range: source_range.clone(),
            target_range: start..start + name.len(),
            kind: VizeSemanticLinkKind::VueSetupTemplateRefUnwrap,
        });
    }
}
