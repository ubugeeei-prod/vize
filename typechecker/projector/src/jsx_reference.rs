//! The reference that brings Vue's JSX types into a projected module.

use vize_carton::String as CompactString;

use crate::virtual_ts::{VizeMapping, VizeSemanticLink};

const VUE_JSX_REFERENCE_DIRECTIVE: &str = "/// <reference types=\"vue/jsx\" />\n";

/// Puts the reference first and moves every generated range behind it.
pub fn prepend_vue_jsx_reference(
    code: &mut CompactString,
    mappings: &mut [VizeMapping],
    semantic_links: &mut [VizeSemanticLink],
    prop_default_key_links: &mut [VizeSemanticLink],
) {
    if code.starts_with(VUE_JSX_REFERENCE_DIRECTIVE) {
        return;
    }
    let offset = VUE_JSX_REFERENCE_DIRECTIVE.len();
    let mut prefixed = CompactString::with_capacity(offset + code.len());
    prefixed.push_str(VUE_JSX_REFERENCE_DIRECTIVE);
    prefixed.push_str(code.as_str());
    *code = prefixed;
    for mapping in mappings {
        mapping.gen_range.start += offset;
        mapping.gen_range.end += offset;
        for sub_span in &mut mapping.sub_spans {
            sub_span.gen_range.start += offset;
            sub_span.gen_range.end += offset;
        }
    }
    for link in semantic_links.iter_mut().chain(prop_default_key_links) {
        link.shift_generated_ranges(offset);
    }
}
