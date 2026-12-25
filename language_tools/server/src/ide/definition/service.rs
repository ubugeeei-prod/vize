//! Definition service entry point and Corsa integration.
//!
//! Provides the main `definition` and `definition_with_corsa` methods
//! that dispatch to block-specific handlers.
#![expect(
    clippy::disallowed_types,
    reason = "the Corsa bridge is shared across LSP requests as `Arc<CorsaBridge>`"
)]

#[cfg(feature = "native")]
use std::sync::Arc;

use tower_lsp::lsp_types::GotoDefinitionResponse;

#[cfg(feature = "native")]
use vize_typechecker_session::CorsaBridge;

mod import_target;
#[cfg(feature = "native")]
mod locations;
#[cfg(feature = "native")]
mod template_props;

use super::{IdeContext, component_event, module_specifier, script};
#[cfg(feature = "native")]
use super::{helpers, template};
#[cfg(feature = "native")]
use crate::ide::corsa_support;
#[cfg(feature = "native")]
use crate::ide::is_component_tag;
use crate::ide::template_ref::keys as template_ref_keys;
use crate::virtual_code::{ArtCursorPosition, BlockType};

impl super::DefinitionService {
    /// Get definition for the symbol at the current position.
    pub fn definition(ctx: &IdeContext) -> Option<GotoDefinitionResponse> {
        if crate::ide::template_expression::is_in_template_comment(ctx) {
            return None;
        }
        match ctx.block_type? {
            BlockType::Template => template_ref_keys::definition(ctx)
                .or_else(|| import_target::component_tag_definition(ctx))
                .or_else(|| component_event::definition(ctx))
                .or_else(|| Self::definition_in_template_sync(ctx)),
            BlockType::Script | BlockType::ScriptSetup => template_ref_keys::definition(ctx)
                .or_else(|| module_specifier::definition(ctx))
                .or_else(|| script::definition_in_script(ctx)),
            BlockType::Style(_) => script::definition_in_style(ctx),
            BlockType::Art(ArtCursorPosition::VariantTemplate(_)) => {
                import_target::component_tag_definition(ctx)
                    .or_else(|| component_event::definition(ctx))
                    .or_else(|| Self::definition_in_template_sync(ctx))
            }
            BlockType::Art(_) => None,
        }
    }

    /// Get definition with Corsa support (async version).
    #[cfg(feature = "native")]
    pub async fn definition_with_corsa(
        ctx: &IdeContext<'_>,
        corsa_bridge: Option<Arc<CorsaBridge>>,
    ) -> Option<GotoDefinitionResponse> {
        if crate::ide::template_expression::is_in_template_comment(ctx) {
            return None;
        }
        match ctx.block_type? {
            BlockType::Template => Self::definition_in_template_with_corsa(ctx, corsa_bridge).await,
            BlockType::Script | BlockType::ScriptSetup => {
                Self::definition_in_script_with_corsa(ctx, corsa_bridge).await
            }
            BlockType::Style(_) => script::definition_in_style(ctx),
            BlockType::Art(ArtCursorPosition::VariantTemplate(ref info)) => {
                Self::definition_in_art_variant_with_corsa(ctx, info, corsa_bridge).await
            }
            BlockType::Art(_) => None,
        }
    }

    #[cfg(feature = "native")]
    async fn component_tag_native_target(
        ctx: &IdeContext<'_>,
        bridge: Option<&CorsaBridge>,
    ) -> Option<GotoDefinitionResponse> {
        let name = helpers::get_tag_at_offset(&ctx.content, ctx.offset)?;
        // Vue also accepts lowercase setup imports such as demo_ListView.
        // The native resolver verifies the parsed use, scope and value import.
        if vize_shared_lib::is_platform_tag(&name) {
            return None;
        }
        let path =
            super::component_import::resolve_native_component_file(ctx, &name, bridge?).await?;
        let uri = tower_lsp::lsp_types::Url::from_file_path(path).ok()?;
        let origin = tower_lsp::lsp_types::Position::new(0, 0);
        Some(GotoDefinitionResponse::Scalar(
            tower_lsp::lsp_types::Location {
                uri,
                range: tower_lsp::lsp_types::Range::new(origin, origin),
            },
        ))
    }

    /// Find definition in art variant template with Corsa.
    #[cfg(feature = "native")]
    async fn definition_in_art_variant_with_corsa(
        ctx: &IdeContext<'_>,
        info: &crate::virtual_code::ArtVariantInfo,
        corsa_bridge: Option<Arc<CorsaBridge>>,
    ) -> Option<GotoDefinitionResponse> {
        // Follow imported component aliases and re-export barrels before the
        // direct-file finder can stop at the barrel itself.
        if let Some(def) = import_target::component_tag_definition(ctx) {
            return Some(def);
        }
        if import_target::component_tag_import_target_is_deleted(ctx) {
            return None;
        }
        if let Some(definition) =
            Self::component_tag_native_target(ctx, corsa_bridge.as_deref()).await
        {
            return Some(definition);
        }

        if let Some(definition) = component_event::definition(ctx) {
            return Some(definition);
        }

        // Check if this is a component tag
        if let Some(tag_name) = helpers::get_tag_at_offset(&ctx.content, ctx.offset)
            && is_component_tag(&tag_name)
            && let Some(def) = template::find_component_definition(ctx, &tag_name)
        {
            return Some(def);
        }

        if let Some(def) = template::find_component_prop_definition(ctx) {
            return Some(def);
        }

        if !crate::ide::is_in_vue_template_expression(&ctx.content, ctx.offset) {
            return None;
        }

        // Try Corsa definition lookup first. A variant expression without a generated
        // counterpart still has an authored answer, so a missing mapping falls through
        // to the synchronous lookup below instead of ending the request.
        if let Some(bridge) = corsa_bridge
            && let Some(ref virtual_docs) = ctx.virtual_docs
            && let Some(tmpl) = virtual_docs.art_template(info.variant_index)
            && let Some(vts_offset) = tmpl.source_map.to_generated(ctx.offset)
        {
            let (line, character) = crate::ide::offset_to_position(&tmpl.content, vts_offset);

            if bridge.is_initialized() {
                let vdoc_uri =
                    corsa_support::art_template_request_path(ctx.uri, info.variant_index);
                let Ok(uri) = bridge
                    .open_or_update_virtual_document(&vdoc_uri, &tmpl.content)
                    .await
                else {
                    let definition = Self::definition_in_template_sync(ctx)?;
                    return import_target::normalize_bound_name_definition(ctx, definition);
                };

                if let Ok(locations) = bridge.definition(&uri, line, character).await
                    && !locations.is_empty()
                    && let Some(definition) = Self::convert_lsp_locations(locations, ctx)
                {
                    return import_target::normalize_bound_name_definition(ctx, definition);
                }
            }
        }

        // Fall back to synchronous definition, unwrapping only an actual
        // import-alias answer so template-local shadowing remains intact.
        let definition = Self::definition_in_template_sync(ctx)?;
        import_target::normalize_bound_name_definition(ctx, definition)
    }

    /// Find definition in template with Corsa and component jump support.
    #[cfg(feature = "native")]
    async fn definition_in_template_with_corsa(
        ctx: &IdeContext<'_>,
        corsa_bridge: Option<Arc<CorsaBridge>>,
    ) -> Option<GotoDefinitionResponse> {
        if let Some(definition) = template_ref_keys::definition(ctx) {
            return Some(definition);
        }
        // A successful manual import walk is deterministic and follows barrel
        // re-exports to their source instead of returning the barrel module.
        if let Some(def) = import_target::component_tag_definition(ctx) {
            return Some(def);
        }
        if import_target::component_tag_import_target_is_deleted(ctx) {
            return None;
        }
        if let Some(definition) =
            Self::component_tag_native_target(ctx, corsa_bridge.as_deref()).await
        {
            return Some(definition);
        }

        if let Some(definition) = component_event::definition(ctx) {
            return Some(definition);
        }

        if let Some(tag_name) = helpers::get_tag_at_offset(&ctx.content, ctx.offset)
            && tag_name == "Self"
            && let Some(def) = template::find_component_definition(ctx, &tag_name)
        {
            return Some(def);
        }

        if let Some(definition) =
            Self::definition_for_html_attribute_with_corsa(ctx, corsa_bridge.as_ref()).await
        {
            return Some(definition);
        }

        if let Some(definition) =
            Self::definition_for_html_tag_with_corsa(ctx, corsa_bridge.as_ref()).await
        {
            return Some(definition);
        }

        if let Some(tag_name) = helpers::get_tag_at_offset(&ctx.content, ctx.offset)
            && is_component_tag(&tag_name)
            && let Some(def) = template::find_component_definition(ctx, &tag_name)
        {
            return Some(def);
        }

        if let Some(def) = template::find_component_prop_definition(ctx) {
            return Some(def);
        }

        if let Some(definition) = Self::private_template_definition(ctx, corsa_bridge.as_deref()) {
            return Some(definition);
        }

        if let Some(definition) =
            Self::definition_via_canonical_corsa(ctx, corsa_bridge.as_ref()).await
        {
            return definition.and_then(|definition| {
                import_target::normalize_bound_name_definition(ctx, definition)
            });
        }

        if corsa_support::is_component_attribute_query(ctx) {
            return None;
        }
        let word = helpers::get_word_at_offset(&ctx.content, ctx.offset)?;

        if word.is_empty() {
            return None;
        }

        if !crate::ide::is_in_vue_template_expression(&ctx.content, ctx.offset) {
            return Self::definition_in_template_sync(ctx);
        }

        // Check if this is a props property access
        if let Some(def) = template::find_props_property_definition(ctx, &word) {
            return Some(def);
        }

        // Check if this is a prop name used directly in template
        if helpers::is_in_vue_directive_expression(ctx)
            && let Some(descriptor) = ctx.descriptor()
            && let Some(def) = template::find_prop_definition_by_name(ctx, descriptor, &word)
        {
            return Some(def);
        }

        // Fall back to synchronous definition, unwrapping only an actual
        // import-alias answer so template-local shadowing remains intact.
        let definition = Self::definition_in_template_sync(ctx)?;
        import_target::normalize_bound_name_definition(ctx, definition)
    }

    /// A positive exact private declaration, never a spelling-based answer.
    #[cfg(feature = "native")]
    fn private_template_definition(
        ctx: &IdeContext<'_>,
        bridge: Option<&CorsaBridge>,
    ) -> Option<GotoDefinitionResponse> {
        bridge.filter(|bridge| bridge.is_initialized())?;
        Self::private_template_declaration(ctx)
    }

    #[cfg(feature = "native")]
    fn private_template_declaration(ctx: &IdeContext<'_>) -> Option<GotoDefinitionResponse> {
        use tower_lsp::lsp_types::{Location, WorkspaceEdit};

        if ctx.uri.scheme() != "file"
            || !matches!(ctx.block_type, Some(BlockType::Template))
            || !crate::ide::is_in_vue_template_expression(&ctx.content, ctx.offset)
        {
            return None;
        }
        let resident = Self::private_definition_resident(ctx)?;
        let (name, declaration) =
            crate::ide::ReferencesService::private_setup_rename_declaration(ctx)?;
        let (_, spans) =
            crate::ide::references::structural::private_setup_prepare(ctx, &name, declaration)?;
        let (line, character) = crate::ide::offset_to_position(&ctx.content, declaration.0);
        let (end_line, end_character) = crate::ide::offset_to_position(&ctx.content, declaration.1);
        let range = tower_lsp::lsp_types::Range::new(
            tower_lsp::lsp_types::Position::new(line, character),
            tower_lsp::lsp_types::Position::new(end_line, end_character),
        );
        if !spans
            .iter()
            .any(|span| span.range == range && span.new_text == name.as_str())
        {
            return None;
        }
        let mut changes = std::collections::HashMap::new();
        changes.insert(ctx.uri.clone(), spans);
        let proof = WorkspaceEdit {
            changes: Some(changes),
            document_changes: None,
            change_annotations: None,
        };
        if !corsa_support::RenameScope::native(ctx).admits_authored(&proof)
            || Self::private_definition_resident(ctx)? != resident
        {
            return None;
        }
        Some(GotoDefinitionResponse::Scalar(Location {
            uri: ctx.uri.clone(),
            range,
        }))
    }

    #[cfg(feature = "native")]
    fn private_definition_resident(ctx: &IdeContext<'_>) -> Option<(i32, u64)> {
        let document = ctx.state.documents.get(ctx.uri)?;
        (document.uri == *ctx.uri
            && document.language_id == "vue"
            && Arc::ptr_eq(&document.text_snapshot(), &ctx.content))
        .then_some((document.version, document.revision()))
    }

    /// Find definition in script with Corsa support.
    #[cfg(feature = "native")]
    async fn definition_in_script_with_corsa(
        ctx: &IdeContext<'_>,
        corsa_bridge: Option<Arc<CorsaBridge>>,
    ) -> Option<GotoDefinitionResponse> {
        if let Some(definition) = template_ref_keys::definition(ctx) {
            return Some(definition);
        }
        if module_specifier::specifier_at_offset(&ctx.content, ctx.offset).is_some() {
            if let Some(bridge) = corsa_bridge.as_ref()
                && bridge.is_initialized()
                && let Some(definition) = module_specifier::definition_with_corsa(ctx, bridge).await
            {
                return Some(definition);
            }
            return module_specifier::definition(ctx);
        }

        // An imported name unwraps to the exported declaration before any
        // checker round-trip: the checker answers with the local alias — the
        // import statement itself — which reads as a self-jump (#3893).
        if let Some(definition) = import_target::definition(ctx) {
            return Some(definition);
        }

        if let Some(definition) = script::definition_in_script(ctx) {
            let is_define_art_source =
                crate::ide::musea::define_art_source_at_offset(&ctx.content, ctx.uri, ctx.offset)
                    .is_some();
            if is_define_art_source {
                return Some(definition);
            }
        }

        let word = helpers::get_script_identifier_at_offset(&ctx.content, ctx.offset)?;

        if word.is_empty() {
            return None;
        }

        // A standalone Art setup has no canonical document; its setup
        // projection answers before the spelling-based fallback below.
        if let Some(bridge) = corsa_bridge.as_ref()
            && let Some(query) = corsa_support::open_art_script_query(ctx, bridge).await
            && let Ok(locations) = bridge
                .definition(&query.request_uri, query.line, query.character)
                .await
            && let Some(response) = Self::convert_lsp_locations(locations, ctx)
        {
            return Some(response);
        }

        // Try Corsa definition lookup first via the canonical Vue virtual TS.
        if let Some(bridge) = corsa_bridge.as_ref()
            && bridge.is_initialized()
            && let Some(doc) = corsa_support::open_canonical_virtual_document(ctx, bridge).await
            && let Some((line, character)) =
                corsa_support::canonical_source_offset_to_position(&doc, ctx.offset)
            && let Ok(locations) = bridge.definition(&doc.request_uri, line, character).await
            && !locations.is_empty()
        {
            let locations = corsa_support::map_canonical_corsa_locations(ctx, &doc, locations);
            if let Some(response) = locations::convert(locations) {
                return Some(response);
            }
        }

        // Fall back to synchronous definition
        script::definition_in_script(ctx)
    }

    #[cfg(feature = "native")]
    async fn definition_via_canonical_corsa(
        ctx: &IdeContext<'_>,
        corsa_bridge: Option<&Arc<CorsaBridge>>,
    ) -> Option<Option<GotoDefinitionResponse>> {
        let bridge = corsa_bridge?;
        if !bridge.is_initialized() {
            return None;
        }

        let doc = corsa_support::open_canonical_virtual_document(ctx, bridge).await?;
        let attribute = corsa_support::component_attribute_position(ctx, &doc);
        let (line, character) = match attribute {
            Some(Some(position)) => position,
            Some(None) => return Some(None),
            None => corsa_support::canonical_source_offset_to_position(&doc, ctx.offset)?,
        };
        let locations = bridge
            .definition(&doc.request_uri, line, character)
            .await
            .ok()?;
        if locations.is_empty() {
            return None;
        }

        let locations = template_props::declarations(bridge, &doc, locations).await?;
        let locations = corsa_support::map_canonical_corsa_locations(ctx, &doc, locations);
        let mapped = locations::convert(locations);
        if attribute.is_some() {
            Some(mapped)
        } else {
            mapped.map(Some)
        }
    }

    /// Convert a Corsa location to tower-lsp Location.
    #[cfg(feature = "native")]
    fn convert_lsp_locations(
        locations: Vec<vize_typechecker_session::LspLocation>,
        ctx: &IdeContext<'_>,
    ) -> Option<GotoDefinitionResponse> {
        let locations = corsa_support::map_corsa_locations(ctx, locations);
        locations::convert(locations)
    }
}

// Plain `cfg(test)` lets clippy recognize the fixture helpers as test code.
#[cfg(test)]
#[cfg(feature = "native")]
mod private_setup_tests;
