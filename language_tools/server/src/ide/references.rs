//! References provider for Vue SFC files.
//!
//! Provides find-all-references for:
//! - Script bindings used in template
//! - Script bindings used in other script code
#![expect(
    clippy::disallowed_types,
    reason = "tower-lsp lsp_types take std String/HashMap values, built with to_string/format!"
)]
//! - Script bindings used in style v-bind()

#[cfg(feature = "native")]
mod art;
#[cfg(feature = "native")]
mod canonical;
#[cfg(all(test, feature = "native"))]
mod corsa_tests;
mod script;
pub(in crate::ide) mod structural;
pub(crate) use structural::snapshot::{
    Cell as StructuralSnapshotCell, Owner as StructuralSnapshotOwner,
};
mod template;

#[cfg(feature = "native")]
use std::sync::Arc;

use tower_lsp::lsp_types::Location;

#[cfg(feature = "native")]
use vize_typechecker_session::CorsaBridge;

use super::IdeContext;
#[cfg(feature = "native")]
use crate::ide::corsa_support;
#[cfg(feature = "native")]
use crate::virtual_code::{ArtCursorPosition, BlockType};

/// References service for finding all references to a symbol.
pub struct ReferencesService;

impl ReferencesService {
    #[cfg(feature = "native")]
    fn get_word_at_offset(content: &str, offset: usize) -> Option<String> {
        crate::ide::token_at_offset(content, offset, |c| {
            c.is_ascii_alphanumeric() || c == b'_' || c == b'$'
        })
    }

    /// Find all references to the symbol at the current position.
    pub fn references(ctx: &IdeContext, include_declaration: bool) -> Option<Vec<Location>> {
        if let Some(key) = crate::ide::template_ref::keys::key_at_offset(ctx) {
            return Some(key.locations(ctx));
        }
        if crate::ide::template_scope::needs_patterned_navigation(ctx) {
            return None;
        }
        structural::references(ctx, include_declaration)
    }

    /// Answer private setup bindings before obtaining or initializing a checker.
    #[cfg(feature = "native")]
    pub(crate) fn setup_local_references(
        ctx: &IdeContext<'_>,
        include_declaration: bool,
    ) -> Option<Vec<Location>> {
        structural::component_references(ctx, include_declaration)
            .or_else(|| canonical::setup_local_references(ctx, include_declaration))
    }

    /// A declaration witness for the stricter, query-local private rename path.
    #[cfg(feature = "native")]
    pub(crate) fn private_setup_rename_declaration(
        ctx: &IdeContext<'_>,
    ) -> Option<(vize_shared_lib::String, (usize, usize))> {
        canonical::private_setup_rename_declaration(ctx)
    }

    /// Find all references using Corsa when available, with synchronous fallback.
    #[cfg(feature = "native")]
    pub async fn references_with_corsa(
        ctx: &IdeContext<'_>,
        include_declaration: bool,
        corsa_bridge: Option<Arc<CorsaBridge>>,
    ) -> Option<Vec<Location>> {
        if let Some(key) = crate::ide::template_ref::keys::key_at_offset(ctx) {
            return Some(key.locations(ctx));
        }
        // Any other static attribute value names no script symbol, even when
        // a same-spelled binding exists.
        if ctx.is_in_template()
            && crate::ide::corsa_support::in_static_attribute_value(&ctx.content, ctx.offset)
        {
            return None;
        }
        if let Some(locations) = Self::setup_local_references(ctx, include_declaration) {
            return Some(locations);
        }
        Self::project_references_with_corsa(ctx, include_declaration, corsa_bridge).await
    }

    /// Project-aware references once private setup bindings were ruled out.
    #[cfg(feature = "native")]
    pub(crate) async fn project_references_with_corsa(
        ctx: &IdeContext<'_>,
        include_declaration: bool,
        corsa_bridge: Option<Arc<CorsaBridge>>,
    ) -> Option<Vec<Location>> {
        // The ordinary canonical SFC does not contain custom art templates.
        // Resolve the selected variant before another template can answer.
        if let Some(BlockType::Art(ArtCursorPosition::VariantTemplate(ref info))) = ctx.block_type
            && !corsa_support::is_component_attribute_query(ctx)
        {
            return art::variant_references(
                ctx,
                info,
                include_declaration,
                corsa_bridge.as_deref(),
            )
            .await;
        }
        let canonical_locations =
            canonical::references(ctx, include_declaration, corsa_bridge.as_deref()).await;
        if crate::ide::template_scope::needs_patterned_navigation(ctx) {
            return canonical_locations;
        }
        let art_locations =
            art::shared_script_references(ctx, include_declaration, corsa_bridge.as_deref()).await;
        if canonical_locations.is_some() {
            if art_locations.is_none() {
                return canonical_locations;
            }
            return corsa_support::merge_canonical_locations(
                canonical_locations,
                art_locations,
                None,
            );
        }
        if corsa_support::is_component_attribute_query(ctx) {
            return Some(Vec::new());
        }
        let Some(block_type) = ctx.block_type else {
            return canonical_locations;
        };

        let corsa_locations = match block_type {
            BlockType::Template => {
                Self::template_references_with_corsa(
                    ctx,
                    include_declaration,
                    corsa_bridge.as_deref(),
                )
                .await
            }
            BlockType::Script | BlockType::ScriptSetup => {
                Self::script_references_with_corsa(
                    ctx,
                    include_declaration,
                    matches!(block_type, BlockType::ScriptSetup),
                    corsa_bridge.as_deref(),
                )
                .await
            }
            BlockType::Style(_) | BlockType::Art(_) => None,
        };

        // Corsa only answers for the virtual document the request opened, so
        // the authored hits carry the other blocks of this SFC.
        corsa_support::merge_canonical_locations(
            canonical_locations,
            corsa_support::merge_canonical_locations(None, corsa_locations, art_locations),
            Self::references(ctx, include_declaration),
        )
    }

    #[cfg(feature = "native")]
    async fn template_references_with_corsa(
        ctx: &IdeContext<'_>,
        include_declaration: bool,
        bridge: Option<&CorsaBridge>,
    ) -> Option<Vec<Location>> {
        let bridge = bridge?;
        let virtual_docs = ctx.virtual_docs.as_ref()?;
        let template = virtual_docs.template.as_ref()?;
        let vts_offset =
            crate::ide::hover::HoverService::sfc_to_virtual_ts_offset(ctx, ctx.offset)?;
        let (line, character) = crate::ide::offset_to_position(&template.content, vts_offset);
        let request_path = corsa_support::template_request_path(ctx.uri);
        let uri = bridge
            .open_or_update_virtual_document(&request_path, &template.content)
            .await
            .ok()?;

        let locations = bridge
            .references(&uri, line, character, include_declaration)
            .await
            .ok()?;
        let locations = corsa_support::map_corsa_locations(ctx, locations);

        if locations.is_empty() {
            None
        } else {
            Some(locations)
        }
    }

    #[cfg(feature = "native")]
    async fn script_references_with_corsa(
        ctx: &IdeContext<'_>,
        include_declaration: bool,
        is_setup: bool,
        bridge: Option<&CorsaBridge>,
    ) -> Option<Vec<Location>> {
        let bridge = bridge?;
        let virtual_docs = ctx.virtual_docs.as_ref()?;
        let script_doc = if is_setup {
            virtual_docs.script_setup.as_ref()
        } else {
            virtual_docs.script.as_ref()
        }?;
        let vts_offset =
            crate::ide::hover::HoverService::sfc_to_virtual_ts_script_offset(ctx, ctx.offset)?;
        let (line, character) = crate::ide::offset_to_position(&script_doc.content, vts_offset);
        let request_path = corsa_support::script_request_path(ctx.uri, is_setup);
        let uri = bridge
            .open_or_update_virtual_document(&request_path, &script_doc.content)
            .await
            .ok()?;

        let locations = bridge
            .references(&uri, line, character, include_declaration)
            .await
            .ok()?;
        let locations = corsa_support::map_corsa_locations(ctx, locations);

        if locations.is_empty() {
            None
        } else {
            Some(locations)
        }
    }
}
