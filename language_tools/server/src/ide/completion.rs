//! Completion provider for Vue SFC files.
//!
//! Provides context-aware completions for:
//! - Template expressions and directives
//! - Script bindings and imports
//! - CSS properties and Vue-specific selectors
//! - Real completions from Corsa (when available)
//!
//! Uses vize_semantic for accurate scope analysis and type information.
#![expect(
    clippy::disallowed_methods,
    reason = "completion items are tower-lsp payloads built from std `String` text"
)]

mod dispatch;
mod imports;
mod items;
mod literal_context;
#[cfg(feature = "native")]
mod native_items;
#[cfg(feature = "native")]
mod resolve;
mod script;
mod service;
#[cfg(feature = "native")]
mod service_corsa_template;
mod service_inline_art;
#[cfg(feature = "native")]
mod static_object;
mod style;
pub(crate) mod template;

#[cfg(test)]
mod art_tests;
#[cfg(test)]
mod auto_import_tests;
#[cfg(test)]
mod component_alias_props_tests;
#[cfg(test)]
mod component_emits_tests;
#[cfg(test)]
mod component_lower_camel_props_tests;
#[cfg(all(test, feature = "native"))]
mod component_member_visibility_tests;
#[cfg(test)]
mod component_options_api_props_tests;
#[cfg(test)]
mod component_props_tests;
#[cfg(test)]
mod component_pug_props_tests;
#[cfg(test)]
mod css_module_tests;
#[cfg(test)]
mod dedup_tests;
#[cfg(test)]
mod dynamic_slot_argument_tests;
#[cfg(test)]
mod split_component_props_tests;
#[cfg(test)]
mod static_object_tests;
#[cfg(test)]
mod template_event_tests;
// `insta`'s snapshot macros expand through the disallowed `std::format!`; the
// expansion is inside `insta`, so only an allow at the test module can silence
// it. See CONTRIBUTING.md, "Snapshot assertions in test targets".
#[expect(
    clippy::disallowed_macros,
    reason = "insta snapshot assertions expand through std::format!; see CONTRIBUTING.md"
)]
#[expect(clippy::string_slice, reason = "tests assert by panicking")]
#[cfg(test)]
mod tests;

// Cross-module reuse: inlay-hint code resolves reactive binding types with
// the same heuristic that script completion uses.
pub(crate) use script::infer_reactive_value_type;

pub use dispatch::{CompletionService, TRIGGER_CHARACTERS, trigger_characters};
// Shared cursor-context predicates used by the block-specific handlers.
pub(crate) use dispatch::{
    is_inside_art_tag, is_inside_html_comment, is_inside_variant_tag, should_suggest_art_block,
    should_suggest_variant_block,
};

#[cfg(feature = "experimental-style-module-products")]
pub use template::{StyleModuleRefusal, StyleModuleToolProducts};
