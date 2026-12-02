//! Share current structural checks without granting access to an opaque sink.

use super::{L2TemplateError, L2TemplateParts};

pub(in crate::artifact) fn check(parts: &L2TemplateParts<'_>) -> Result<u32, L2TemplateError> {
    super::check_with(parts, |count| {
        // Keep record validation at its original position: after the node
        // walk, before scope/fact tables, with the same first-error order.
        for (record, provenance) in parts.provenance.iter().enumerate() {
            super::span(parts.source, provenance.node, provenance.span)?;
            if let Some(node) = provenance.node
                && node.index() >= count
            {
                return Err(L2TemplateError::DanglingProvenance { record, node });
            }
        }
        Ok(())
    })
}

/// Generic debug observers see current structure, never hidden provenance.
#[cfg(debug_assertions)]
pub(in crate::artifact) fn structural<P>(
    parts: &L2TemplateParts<'_, P>,
) -> Result<u32, L2TemplateError> {
    super::check_with(parts, |_| Ok(()))
}
