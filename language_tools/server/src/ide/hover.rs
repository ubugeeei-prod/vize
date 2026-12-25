//! Hover information provider.
//!
//! Contextual hover information for template expressions/bindings and Vue directives.
#![expect(
    clippy::disallowed_types,
    clippy::disallowed_methods,
    clippy::disallowed_macros,
    reason = "tower_lsp::lsp_types payloads take std `String`, built with `to_string()` and `format!`"
)]

mod backend;
mod builder;
#[cfg(feature = "native")]
mod component_import;
mod component_prop;
mod component_tag;
#[cfg(feature = "native")]
mod corsa;
#[cfg(all(test, feature = "native"))]
mod corsa_tests;
mod declaration_keyword;
#[cfg(feature = "native")]
mod html;
mod petite_vue;
mod script;
mod script_type_infer;
mod style;
mod template;
#[cfg(feature = "native")]
mod v_model;

pub use builder::HoverBuilder;
#[cfg(feature = "native")]
pub(crate) use component_import::{component_contract_inline, contains_generated_component_marker};
#[cfg(feature = "native")]
use std::sync::Arc;
use tower_lsp::lsp_types::Hover;

use super::IdeContext;
use crate::virtual_code::{ArtCursorPosition, BlockType};
#[cfg(feature = "native")]
use vize_typechecker_session::CorsaBridge;
/// Hover service for providing contextual information.
pub struct HoverService;

impl HoverService {
    /// Get hover information for the given context.
    pub fn hover(ctx: &IdeContext) -> Option<Hover> {
        match ctx.block_type? {
            _ if crate::ide::template_expression::is_in_template_comment(ctx) => None,
            BlockType::Template => Self::hover_template(ctx),
            BlockType::Script => Self::hover_script(ctx, false),
            BlockType::ScriptSetup => Self::hover_script(ctx, true),
            BlockType::Style(index) => Self::hover_style(ctx, index),
            BlockType::Art(ArtCursorPosition::VariantTemplate(_)) => Self::hover_template(ctx),
            BlockType::Art(_) => None,
        }
    }

    /// Answer markup without constructing a TypeScript project.
    ///
    /// Vue directives, component contracts, and native markup in sessions that
    /// disabled typechecking do not need Corsa. Keeping this gate separate lets
    /// the server answer them before starting a large workspace's type project,
    /// while typecheck sessions retain exact DOM types from their live backend.
    #[cfg(feature = "native")]
    pub(crate) fn hover_resident_markup(ctx: &IdeContext<'_>) -> Option<Hover> {
        match ctx.block_type? {
            BlockType::Template => {
                let word = Self::get_word_at_offset(&ctx.content, ctx.offset);
                if word.is_empty() {
                    return None;
                }
                if ctx.state.is_lsp_typecheck_enabled()
                    && (corsa::is_slot_name_query(ctx)
                        || crate::ide::definition::helpers::get_attribute_and_component_at_offset(
                            ctx,
                        )
                        .is_some_and(|(attribute, tag)| {
                            crate::ide::corsa_support::native_dom_attribute_info(&tag, &attribute)
                                .is_some()
                        })
                        || crate::ide::definition::helpers::get_tag_at_offset(
                            &ctx.content,
                            ctx.offset,
                        )
                        .is_some_and(|tag| {
                            crate::ide::corsa_support::native_dom_tag_info(&tag).is_some()
                        }))
                {
                    return None;
                }
                let in_expression =
                    crate::ide::is_in_vue_template_expression(&ctx.content, ctx.offset);
                let mut hover = Self::hover_component_tag(ctx).or_else(|| {
                    Self::hover_project_independent_template_markup(
                        ctx,
                        &word,
                        in_expression,
                        !ctx.state.is_lsp_typecheck_enabled(),
                    )
                })?;
                if hover.range.is_none() {
                    hover.range = corsa::authored_hover_token_range(ctx);
                }
                Some(hover)
            }
            _ => None,
        }
    }

    /// Get hover information with Corsa support (async version).
    ///
    /// This method first tries to get type information from Corsa,
    /// then falls back to the synchronous analysis.
    #[cfg(feature = "native")]
    pub async fn hover_with_corsa(
        ctx: &IdeContext<'_>,
        corsa_bridge: Option<Arc<CorsaBridge>>,
    ) -> Option<Hover> {
        match ctx.block_type? {
            _ if crate::ide::template_expression::is_in_template_comment(ctx) => None,
            BlockType::Template => Self::hover_template_with_corsa(ctx, corsa_bridge).await,
            BlockType::Script => Self::hover_script_with_corsa(ctx, false, corsa_bridge).await,
            BlockType::ScriptSetup => Self::hover_script_with_corsa(ctx, true, corsa_bridge).await,
            BlockType::Style(index) => Self::hover_style(ctx, index),
            BlockType::Art(ArtCursorPosition::VariantTemplate(ref info)) => {
                Self::hover_art_variant_with_corsa(ctx, info, corsa_bridge).await
            }
            BlockType::Art(_) => None,
        }
    }

    // Shared utilities.

    /// Get the word at a given offset.
    pub(super) fn get_word_at_offset(content: &str, offset: usize) -> String {
        crate::ide::token_at_offset(content, offset, Self::is_word_char).unwrap_or_default()
    }

    /// Check if a byte is a valid word character.
    #[inline]
    fn is_word_char(c: u8) -> bool {
        c.is_ascii_alphanumeric() || c == b'_' || c == b'-' || c == b'$' || c == b':'
    }
}

#[cfg(test)]
mod tests;

#[cfg(feature = "experimental-literal-products")]
impl HoverService {
    pub(crate) fn literal_binding_override(word: &str, is_setup: bool) -> Option<Hover> {
        Self::hover_vue_api(word)
            .or_else(|| is_setup.then(|| Self::hover_vue_macro(word)).flatten())
    }
}
