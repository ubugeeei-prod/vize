//! Corsa integration for hover.
//!
//! Provides offset conversion between SFC and virtual TypeScript documents,
//! and conversion of Corsa hover responses to LSP hover format.
#![expect(
    clippy::disallowed_types,
    clippy::disallowed_methods,
    reason = "`Arc<CorsaBridge>` is shared across requests and `to_string()` builds std `String` payloads"
)]

use std::sync::Arc;

use tower_lsp::lsp_types::{Hover, HoverContents, MarkupContent, MarkupKind, Range};
use vize_typechecker_session::{CorsaBridge, LspHover, LspHoverContents, LspMarkedString};

use super::HoverService;
use crate::ide::IdeContext;
use crate::virtual_code::ArtVariantInfo;

mod canonical;
mod component_api;
mod documentation;
pub(super) mod instance_return;
mod markdown;
mod range;
pub(super) use component_api::is_slot_name_query;
pub(super) use documentation::{adopt_declaration_documentation, is_member_quick_info};
pub(super) use range::authored_hover_token_range;

impl HoverService {
    /// Convert SFC offset to virtual TS template offset.
    pub(crate) fn sfc_to_virtual_ts_offset(
        ctx: &IdeContext<'_>,
        sfc_offset: usize,
    ) -> Option<usize> {
        let virtual_docs = ctx.virtual_docs.as_ref()?;
        let template = virtual_docs.template.as_ref()?;

        // An offset no mapping covers (static attribute values, text) has no
        // generated counterpart. Reading it as a generated offset would point
        // rename and references at whatever unrelated symbol sits there.
        if crate::utils::is_standalone_html_path(ctx.uri.path()) {
            return template.source_map.to_generated(sfc_offset);
        }

        // Get template block start offset in SFC
        let descriptor = ctx.descriptor()?;
        let template_block = descriptor.template.as_ref()?;
        let template_start = template_block.loc.start;

        // Check if offset is within template
        if sfc_offset < template_start || sfc_offset > template_block.loc.end {
            return None;
        }

        // Calculate relative offset
        let relative_offset = sfc_offset - template_start;

        template.source_map.to_generated(relative_offset)
    }

    /// Convert SFC offset to virtual TS script offset.
    pub(crate) fn sfc_to_virtual_ts_script_offset(
        ctx: &IdeContext<'_>,
        sfc_offset: usize,
    ) -> Option<usize> {
        let virtual_docs = ctx.virtual_docs.as_ref()?;

        if ctx.uri.path().ends_with(".art.vue")
            && let Some(ref script_setup_doc) = virtual_docs.script_setup
            && let Some(offset) = script_setup_doc.source_map.to_generated(sfc_offset)
        {
            return Some(offset);
        }

        let descriptor = ctx.descriptor()?;

        // Try script setup first
        if let Some(ref script_setup) = descriptor.script_setup
            && sfc_offset >= script_setup.loc.start
            && sfc_offset <= script_setup.loc.end
        {
            let relative_offset = sfc_offset - script_setup.loc.start;
            if let Some(ref script_setup_doc) = virtual_docs.script_setup {
                return script_setup_doc
                    .source_map
                    .to_generated(relative_offset)
                    .or(Some(relative_offset));
            }
            return Some(relative_offset);
        }

        // Try regular script
        if let Some(ref script) = descriptor.script
            && sfc_offset >= script.loc.start
            && sfc_offset <= script.loc.end
        {
            let relative_offset = sfc_offset - script.loc.start;
            if let Some(ref script_doc) = virtual_docs.script {
                return script_doc
                    .source_map
                    .to_generated(relative_offset)
                    .or(Some(relative_offset));
            }
            return Some(relative_offset);
        }

        None
    }

    /// Get hover for template context with Corsa support.
    pub(super) async fn hover_template_with_corsa(
        ctx: &IdeContext<'_>,
        corsa_bridge: Option<Arc<CorsaBridge>>,
    ) -> Option<Hover> {
        let word = Self::get_word_at_offset(&ctx.content, ctx.offset);

        if !crate::ide::is_in_vue_template_expression(&ctx.content, ctx.offset) {
            let tag_hover = match Self::hover_component_tag(ctx) {
                Some(hover) => Some(hover),
                None => Self::hover_native_component_tag(ctx, corsa_bridge.as_ref()).await,
            };
            if let Some(mut hover) = tag_hover {
                if hover.range.is_none() {
                    hover.range = authored_hover_token_range(ctx);
                }
                return Some(hover);
            }
            if let Some(hover) = canonical::component_hover(ctx, corsa_bridge.as_ref()).await {
                return Some(hover);
            }
            if component_api::is_slot_name_query(ctx) {
                return component_api::slot_hover(ctx, corsa_bridge.as_ref())
                    .await
                    .or_else(|| Self::hover_template(ctx));
            }
        }

        if !word.is_empty()
            && let Some(hover) = Self::hover_directive(&word)
        {
            return Some(hover);
        }

        if !crate::ide::is_in_vue_template_expression(&ctx.content, ctx.offset)
            && let Some(hover) =
                Self::hover_template_ref_with_corsa(ctx, corsa_bridge.as_ref()).await
        {
            return Some(hover);
        }

        if !crate::ide::is_in_vue_template_expression(&ctx.content, ctx.offset)
            && let Some(hover) =
                Self::hover_html_attribute_with_corsa(ctx, corsa_bridge.as_ref()).await
        {
            return Some(hover);
        }

        if !crate::ide::is_in_vue_template_expression(&ctx.content, ctx.offset)
            && let Some(hover) = Self::hover_html_tag_with_corsa(ctx, corsa_bridge.as_ref()).await
        {
            return Some(hover);
        }

        // petite-vue standalone HTML `v-scope` bindings have no virtual TS
        // declaration for Corsa to resolve; surface them from the scope chain.
        if !word.is_empty()
            && let Some(hover) = Self::hover_petite_vue_scope_binding(ctx, &word)
        {
            return Some(hover);
        }

        if let Some(answer) = canonical::hover(ctx, corsa_bridge.as_ref(), false).await {
            return match answer {
                canonical::Answer::Empty => {
                    super::component_prop::native_attribute_hover(ctx, None, corsa_bridge.as_ref())
                        .await
                        .map(|mut hover| {
                            hover.range = authored_hover_token_range(ctx);
                            hover
                        })
                }
                canonical::Answer::Hover(mut hover) => {
                    if let Some(mut selected) = super::component_prop::native_attribute_hover(
                        ctx,
                        Some(&hover),
                        corsa_bridge.as_ref(),
                    )
                    .await
                    {
                        selected.range = hover.range;
                        hover = selected;
                    }
                    super::declaration_keyword::align_hover(ctx, &word, &mut hover);
                    Some(hover)
                }
            };
        }

        if word.is_empty() {
            return None;
        }

        Self::hover_template(ctx).map(|mut hover| {
            if hover.range.is_none() {
                hover.range = authored_hover_token_range(ctx);
            }
            hover
        })
    }

    async fn hover_template_ref_with_corsa(
        ctx: &IdeContext<'_>,
        corsa_bridge: Option<&Arc<CorsaBridge>>,
    ) -> Option<Hover> {
        let target = crate::ide::template_ref::target_at_offset(ctx)?;
        let bridge = corsa_bridge?;
        if !bridge.is_initialized() {
            return None;
        }

        let doc = crate::ide::corsa_support::open_canonical_virtual_document(ctx, bridge).await?;
        let (line, character) = crate::ide::corsa_support::canonical_source_offset_to_position(
            &doc,
            target.binding_start,
        )?;
        let hover = bridge
            .hover(&doc.request_uri, line, character)
            .await
            .ok()??;
        let mut converted = Self::convert_lsp_hover(hover);
        converted.range = Some(target.value_range(&ctx.content));
        Some(converted)
    }

    /// Get hover for an art variant template with Corsa.
    ///
    /// Maps the art variant offset to the virtual TS offset and requests hover from Corsa.
    pub(super) async fn hover_art_variant_with_corsa(
        ctx: &IdeContext<'_>,
        info: &ArtVariantInfo,
        corsa_bridge: Option<Arc<CorsaBridge>>,
    ) -> Option<Hover> {
        let word = Self::get_word_at_offset(&ctx.content, ctx.offset);

        if word.is_empty() {
            return None;
        }

        // Check for Vue directives first; these do not need Corsa.
        if let Some(hover) = Self::hover_directive(&word) {
            return Some(hover);
        }

        // Try to get type information from Corsa via virtual TypeScript.
        // Typed art documents share absolute SFC offsets across script and template
        // mappings, but a variant whose expression has no generated counterpart must
        // still answer from the authored template rather than returning nothing.
        if let Some(bridge) = corsa_bridge
            && let Some(ref virtual_docs) = ctx.virtual_docs
            && let Some(template) = virtual_docs.art_template(info.variant_index)
            && let Some(vts_offset) = template.source_map.to_generated(ctx.offset)
        {
            // Open in the canonical native project the diagnostics pass uses,
            // so the variant's imports keep resolving once that project owns
            // the session (#13383).
            if bridge.is_initialized() {
                let Some(query) = crate::ide::corsa_support::open_art_template_query(
                    ctx,
                    &bridge,
                    info.variant_index,
                    template,
                    vts_offset,
                )
                .await
                else {
                    return Self::hover_template(ctx);
                };

                if let Ok(Some(hover)) = bridge
                    .hover(&query.request_uri, query.line, query.character)
                    .await
                {
                    let mapped_range = hover
                        .range
                        .as_ref()
                        .and_then(|range| query.authored_range(ctx, range));
                    let mut converted = Self::convert_lsp_hover(hover);
                    converted.range = mapped_range;
                    return Some(converted);
                }
            }
        }

        // Fall back to template hover (croquis analysis)
        Self::hover_template(ctx)
    }

    /// Convert a Corsa hover payload to tower-lsp Hover.
    pub(in crate::ide) fn convert_lsp_hover(lsp_hover: LspHover) -> Hover {
        let value = match lsp_hover.contents {
            LspHoverContents::Markup(markup) => {
                if markup.kind == "markdown" {
                    markup.value
                } else {
                    // Wrap plaintext TypeScript type info in a code block for better rendering
                    Self::wrap_type_info_in_codeblock(&markup.value)
                }
            }
            LspHoverContents::String(s) => {
                // Wrap plaintext in a TypeScript code block
                Self::wrap_type_info_in_codeblock(&s)
            }
            LspHoverContents::Array(items) => items
                .into_iter()
                .map(|item| match item {
                    LspMarkedString::String(s) => Self::wrap_type_info_in_codeblock(&s),
                    LspMarkedString::LanguageString { language, value } => {
                        #[expect(clippy::disallowed_macros, reason = "`format!` builds the std `String` values tower_lsp::lsp_types payloads take")]
                        {
                            format!("```{}\n{}\n```", language, value)
                        }
                    }
                })
                .collect::<Vec<_>>()
                .join("\n\n"),
        };

        let contents = HoverContents::Markup(MarkupContent {
            kind: MarkupKind::Markdown,
            value: Self::decorate_corsa_hover_markdown(&value),
        });

        let range = lsp_hover.range.map(|r| Range {
            start: tower_lsp::lsp_types::Position {
                line: r.start.line,
                character: r.start.character,
            },
            end: tower_lsp::lsp_types::Position {
                line: r.end.line,
                character: r.end.character,
            },
        });

        Hover { contents, range }
    }
}
