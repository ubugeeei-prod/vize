//! Rewrites of generated content-mapper text.

use vize_l0::String as CompactString;

use super::super::vue_codegen::javascript_syntax::generated_text;
use crate::virtual_ts::diagnostic_ownership::DiagnosticOwnershipCollector;
use crate::virtual_ts::{VizeMapping, VizeSemanticLink};

const PRIVATE_MODULE: &str = "vize:virtual-ts";
const PUBLISHED_MODULE: &str = "vize/virtual-ts";
pub(super) const TYPESCRIPT_NOCHECK_DIRECTIVE: &str = "// @ts-nocheck\n";
/// Declaration emit drops the type-only import that loads the helper types and
/// keeps this reference, so a written declaration finds them on its own.
pub(super) const HELPER_REFERENCE: &str =
    "/// <reference types=\"vize/virtual-ts\" preserve=\"true\" />\n";

pub(super) fn publish_content_mapper_text(
    code: &mut CompactString,
    diagnostic_ownership: Option<&DiagnosticOwnershipCollector>,
    share_virtual_module: bool,
    javascript: bool,
) {
    let helper_start = code.len();
    // The JavaScript rewrite already declared a recorded helper in its scope.
    if !javascript || diagnostic_ownership.is_none() {
        append_attr_value_helper(code, diagnostic_ownership, share_virtual_module);
    }
    if javascript && let Some(helper) = code.get(helper_start..).and_then(generated_text) {
        code.truncate(helper_start);
        code.push_str(&helper);
    }
    if !share_virtual_module {
        return;
    }
    // Both spellings have the same length, so no generated coordinate moves.
    debug_assert_eq!(PRIVATE_MODULE.len(), PUBLISHED_MODULE.len());
    let starts = memchr::memmem::find_iter(code.as_bytes(), PRIVATE_MODULE).collect::<Vec<_>>();
    for start in starts.into_iter().rev() {
        let end = start + PRIVATE_MODULE.len();
        code.replace_range(start..end, PUBLISHED_MODULE);
    }
}

/// Owned per-prop checks publish their already-qualified module helper here,
/// after the native projection and every mapped suffix are complete. Test-only
/// ownership-free transforms retain the original unqualified helper path.
fn append_attr_value_helper(
    code: &mut CompactString,
    diagnostic_ownership: Option<&DiagnosticOwnershipCollector>,
    share_virtual_module: bool,
) {
    if let Some(collector) = diagnostic_ownership
        && let Some(helper) = collector.borrow().attr_value_helper()
    {
        code.push_str(helper);
    } else if diagnostic_ownership.is_none()
        && memchr::memmem::find(
            code.as_bytes(),
            crate::virtual_ts::ATTR_VALUE_REFERENCE.as_bytes(),
        )
        .is_some()
    {
        code.push_str(crate::virtual_ts::attr_value_declaration(
            share_virtual_module,
        ));
    }
}

pub(super) fn prepend_line(
    line: &str,
    code: &mut CompactString,
    mappings: &mut [VizeMapping],
    semantic_links: &mut [VizeSemanticLink],
    prop_default_key_links: &mut [VizeSemanticLink],
) {
    let offset = line.len();
    let mut prefixed = CompactString::with_capacity(offset + code.len());
    prefixed.push_str(line);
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

#[cfg(test)]
mod tests {
    use super::{CompactString, PRIVATE_MODULE, PUBLISHED_MODULE, publish_content_mapper_text};

    #[test]
    fn publishing_renames_only_the_private_virtual_module() {
        let source = "/// <reference types=\"$PublicComponentAttrs 日本 🧭\" />\r\nimport type {} from \"vize:virtual-ts\";\r\ntype $PublicComponentAttrs = {};\r\n";
        let mut private = CompactString::from(source);
        publish_content_mapper_text(&mut private, None, false, false);
        assert_eq!(private, source);
        let mut shared = CompactString::from(source);
        publish_content_mapper_text(&mut shared, None, true, false);
        assert_eq!(shared, source.replace(PRIVATE_MODULE, PUBLISHED_MODULE));
    }
}
