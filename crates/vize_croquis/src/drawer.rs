//! Croquis drawer for Vue SFC semantics.
//!
//! A [`Drawer`] walks script and template inputs, then returns the [`Croquis`] it drew.
//! Existing `Analyzer` names are kept as compatibility aliases in [`crate::analyzer`].

mod core;
#[cfg(any(test, feature = "legacy-differential"))]
pub mod differential;
mod helpers;
mod lint_template;
mod module_exports;
mod occurrences;
mod options;
mod script;
mod source_offsets;
mod template;
mod template_references;
mod template_semantic_reuse;
pub use template_semantic_reuse::{
    TemplateSemanticReuse, collect_petite_semantic_reuse, collect_template_semantic_reuse,
};
mod unused;
pub use template::{dynamic_component_alias, is_dynamic_component_alias};
pub use template_references::{
    TemplateReference, TemplateReferenceGap, TemplateReferenceGapKind, TemplateReferenceOwner,
    TemplateReferences, collect_lint_template_references, collect_template_references,
};

#[cfg(test)]
mod tests;

pub use core::Drawer;
pub use helpers::{
    EventHandlerExpression, IdentifierRef, RetainedIdentifierRef, VForBindingParameters,
    VForScopeAliases, classify_event_handler, classify_event_handler_with_identifier,
    extract_identifier_refs_checked, extract_identifier_refs_oxc,
    extract_identifier_refs_retained_only, extract_identifier_refs_retained_with_witness,
    extract_identifier_refs_with_witness, extract_identifier_uses_checked,
    extract_identifiers_checked, extract_identifiers_oxc, extract_inline_callback_params,
    extract_slot_props, is_builtin_directive, is_component_tag, is_keyword, parse_v_for_expression,
    parse_v_for_scope_expression, retain_v_for_binding_parameters,
    retain_v_for_binding_parameters_with_source, retained_binding_declarations,
    retained_expression_refs, strip_js_comments, strip_js_comments_with_offsets,
};
pub use lint_template::{CompatibilityView, LintTemplate};
pub use options::DrawerOptions;
pub use source_offsets::{AuthoredSourceOffsets, attribute_source_offset, text_source_offset};

#[cfg(feature = "original-style-bindings")]
pub use helpers::extract_identifiers_retained;
