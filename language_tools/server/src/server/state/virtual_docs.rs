//! Virtual document generation and caching.

use std::path::PathBuf;
use std::sync::Arc;

use dashmap::DashMap;
use tower_lsp::lsp_types::Url;

use crate::utils::is_standalone_html_path;
use crate::virtual_code::VirtualDocuments;

use super::ServerState;

mod art;
mod cache;
pub(super) use cache::CachedVirtualDocuments;

use art::{
    add_inline_art_template_virtual_docs, art_script_setup_isolated,
    generate_art_script_setup_virtual_doc,
};

#[cfg(feature = "retained-program")]
fn petite_semantic_reuse(
    allocator: &vize_shared_lib::Allocator,
    root: &vize_ast::RootNode<'_>,
    content: &str,
) -> Option<vize_semantic::drawer::TemplateSemanticReuse> {
    let owner = vize_ir_l1::markup::htmlish::document::ParsedDocument::lex_in(
        allocator,
        vize_shared_lib::SourceRoot::new(content).ok()?,
    );
    let document = vize_ir_l2::dialect::petite::PetiteDocument::lower_in(allocator, &owner).ok()?;
    vize_semantic::drawer::collect_petite_semantic_reuse(root, &document)
}

#[cfg(not(feature = "retained-program"))]
fn petite_semantic_reuse(
    _allocator: &vize_shared_lib::Allocator,
    _root: &vize_ast::RootNode<'_>,
    _content: &str,
) -> Option<vize_semantic::drawer::TemplateSemanticReuse> {
    None
}

fn script_projection<'a>(
    descriptor: &'a vize_compiler_sfc::SfcDescriptor<'a>,
) -> (Option<&'a str>, bool, u32) {
    if let Some(block) = descriptor.script_setup.as_ref() {
        (Some(block.content.as_ref()), true, block.loc.start as u32)
    } else if let Some(block) = descriptor.script.as_ref() {
        (Some(block.content.as_ref()), false, block.loc.start as u32)
    } else {
        (None, false, 0)
    }
}

#[cfg(test)]
mod tests;

impl ServerState {
    /// Generate and cache virtual documents for a document.
    pub fn update_virtual_docs(&self, uri: &Url, content: &str) {
        let Some(revision) = self.virtual_source_revision(uri, content) else {
            return;
        };
        self.produce_virtual_docs(uri, content, revision);
        if let Some((document, revision)) = self.documents.get(uri).zip(revision) {
            document.claim_production(revision);
        }
    }

    /// Produce the documents of an open revision whose notification is still
    /// waiting for its project configuration, so a request that overtakes it
    /// answers for the current text. Readers call this only on a miss, and only
    /// the first one after the notification stored the revision produces it.
    pub(crate) fn prepare_virtual_docs(&self, uri: &Url) -> bool {
        let Some(content) = (self.documents.get(uri)).and_then(|document| {
            let claimed = document.claim_production(document.revision());
            claimed.then(|| document.text_snapshot())
        }) else {
            return false;
        };
        self.update_virtual_docs(uri, &content);
        true
    }

    fn produce_virtual_docs(&self, uri: &Url, content: &str, revision: Option<u64>) {
        let dependencies = self.open_imports.prepare_update(uri, content);
        if !self.with_virtual_revision(uri, revision, || {
            self.open_imports.commit_update(uri, dependencies);
            self.binding_occurrences.remove(uri);
        }) {
            return;
        }
        let config = self.occurrence_config();
        if uri.path().ends_with(".art.vue") {
            self.update_art_virtual_docs(uri, content, revision);
            return;
        }

        if is_standalone_html_path(uri.path()) {
            self.publish_legacy_occurrences(uri, content, revision, config);
            self.update_standalone_html_virtual_docs(uri, content, revision);
            return;
        }

        if crate::utils::is_plain_script_path(uri.path()) {
            self.publish_legacy_occurrences(uri, content, revision, config);
            self.remove_cached_virtual_docs_at_revision(uri, revision);
            return;
        }

        if crate::utils::is_jsx_path(uri.path()) {
            self.publish_legacy_occurrences(uri, content, revision, config);
            self.update_jsx_virtual_docs(uri, content, revision);
            return;
        }

        #[cfg(feature = "native")]
        let descriptor_phase =
            vize_typechecker_session::corsa_bridge::EditorPreparationPhase::start(
                "foreground_sfc_descriptor",
                1,
            );
        let descriptor = self.sfc_descriptor(uri, content);
        #[cfg(feature = "native")]
        descriptor_phase.finish();
        let Some(descriptor) = descriptor else {
            self.remove_virtual_docs_at_revision(uri, revision);
            return;
        };

        let base_uri = uri.path();
        let features = config.features;
        let authored_domain = !config.legacy_vue2
            && crate::virtual_code::PhysicalOccurrences::supports_sfc_descriptor(&descriptor);
        // Include the existing generator lock wait in this foreground boundary.
        #[cfg(feature = "native")]
        let generation_phase =
            vize_typechecker_session::corsa_bridge::EditorPreparationPhase::start(
                "foreground_sfc_virtual_generation",
                1,
            );
        let (mut virtual_docs, facts) =
            if revision.is_some() && authored_domain && (features.references || features.code_lens)
            {
                self.virtual_gen
                    .write()
                    .generate_with_occurrences(&descriptor, base_uri, content)
            } else {
                (
                    self.virtual_gen.write().generate(&descriptor, base_uri),
                    None,
                )
            };
        #[cfg(feature = "native")]
        generation_phase.finish();
        add_inline_art_template_virtual_docs(&mut virtual_docs, &descriptor, base_uri);
        super::art_template_context::attach(&mut virtual_docs);
        self.cache_virtual_docs(uri, revision, virtual_docs);
        if authored_domain {
            self.publish_occurrences(uri, content, revision, config, facts);
        } else {
            self.publish_legacy_occurrences(uri, content, revision, config);
        }
    }

    /// Generate and cache virtual documents for standalone HTML files.
    fn update_standalone_html_virtual_docs(&self, uri: &Url, content: &str, revision: Option<u64>) {
        use crate::virtual_code::{
            VirtualDocuments, project_petite_template_fragment, project_template_fragment,
        };

        let allocator = vize_shared_lib::Allocator::new();
        let (ast, _errors) = vize_parser::parse(&allocator, content);
        let base_uri = uri.path();
        let template_uri = vize_shared_lib::cstr!("{base_uri}.__template.ts").to_string();
        let reuse = self
            .document_dialect(uri, content)
            .is_petite_vue()
            .then(|| petite_semantic_reuse(&allocator, &ast, content))
            .flatten();
        let template_doc = if let Some(reuse) = reuse {
            project_petite_template_fragment(None, false, 0, None, &ast, 0, template_uri, reuse)
        } else {
            project_template_fragment(None, false, 0, None, &ast, 0, template_uri)
        };

        let mut docs = VirtualDocuments::new();
        docs.template = Some(template_doc);
        self.cache_virtual_docs(uri, revision, docs);
    }

    /// Generate and cache virtual documents for a `.jsx`/`.tsx` document.
    ///
    /// JSX/TSX components are not SFCs, so the only embedded-language virtual
    /// documents they produce are the CSS blocks of any `<style scoped>` (#1495,
    /// #1498). The type-aware features build their own per-request virtual TS
    /// (see [`crate::ide::JsxService`]); this cache only needs to expose the
    /// scoped CSS so the editor's CSS service gets diagnostics + source mapping,
    /// mirroring the SFC style virtual-document path.
    fn update_jsx_virtual_docs(&self, uri: &Url, content: &str, revision: Option<u64>) {
        let styles = crate::ide::JsxScopedStyleService::virtual_css_documents(content, uri);
        if styles.is_empty() {
            self.remove_cached_virtual_docs_at_revision(uri, revision);
            return;
        }
        let mut docs = VirtualDocuments::new();
        docs.styles = styles;
        self.cache_virtual_docs(uri, revision, docs);
    }

    /// Generate and cache virtual documents for an art file (*.art.vue).
    ///
    /// Uses the default variant's template as the synthetic template block,
    /// and generates virtual docs for script_setup if present.
    fn update_art_virtual_docs(&self, uri: &Url, content: &str, revision: Option<u64>) {
        use crate::virtual_code::{
            PhysicalOccurrences, ScriptCodeGenerator, VirtualDocuments,
            project_template_fragment_with_occurrences,
        };

        let allocator = vize_shared_lib::Allocator::new();
        let Ok(art_desc) = vize_gallery::parse_art(
            &allocator,
            content,
            vize_gallery::ArtParseOptions::default(),
        ) else {
            self.remove_virtual_docs_at_revision(uri, revision);
            return;
        };

        let base_uri = uri.path();
        let config = self.occurrence_config();
        let features = config.features;
        let capture = revision.is_some()
            && !config.legacy_vue2
            && (features.references || features.code_lens);
        let mut docs = VirtualDocuments::new();
        let descriptor = self.sfc_descriptor(uri, content);
        // This existing fragment analysis owns only its selected script and
        // variant templates. Do not call a partial Art relation complete.
        let complete_fragment = descriptor.as_ref().is_some_and(|descriptor| {
            descriptor.styles.is_empty()
                && !(descriptor.script.is_some() && descriptor.script_setup.is_some())
        });
        let authored_domain = !config.legacy_vue2
            && complete_fragment
            && art_desc
                .variants
                .iter()
                .any(|variant| !variant.template.trim().is_empty());
        let capture = capture && authored_domain;
        let mut facts = capture.then(PhysicalOccurrences::default);
        let (script, script_setup, script_offset) = descriptor
            .as_deref()
            .map(script_projection)
            .unwrap_or((None, false, 0));
        let generic = descriptor.as_deref().and_then(|descriptor| {
            vize_typechecker::virtual_ts::GenericParameters::from_setup(content, descriptor)
        });

        // One checker document per variant, so a non-default variant keeps its own mappings.
        docs.art_templates.resize(art_desc.variants.len(), None);

        for (index, variant) in art_desc.variants.iter().enumerate() {
            let template_content = variant.template;
            if template_content.trim().is_empty() {
                continue;
            }

            let template_allocator = vize_shared_lib::Allocator::new();
            let (ast, errors) = vize_parser::parse(&template_allocator, template_content);

            let template_ptr = template_content.as_ptr() as usize;
            let source_ptr = content.as_ptr() as usize;
            let block_offset = (template_ptr - source_ptr) as u32;

            let (template_doc, packet) = project_template_fragment_with_occurrences(
                script,
                script_setup,
                script_offset,
                generic.as_ref(),
                &ast,
                block_offset,
                vize_shared_lib::cstr!("{base_uri}.art_variant_{index}.template.ts").to_string(),
                (capture && errors.is_empty()).then_some(content),
            );
            match (facts.as_mut(), packet) {
                (Some(facts), Some(packet)) => facts.merge(packet),
                _ => facts = None,
            }

            if variant.is_default || docs.template.is_none() {
                docs.template = Some(template_doc.clone());
            }

            if let Some(slot) = docs.art_templates.get_mut(index) {
                *slot = Some(template_doc);
            }
        }

        // Generate script_setup virtual doc using SFC parser
        // (SFC parser handles script blocks even in art files)
        if let Some(descriptor) = descriptor.as_ref() {
            if let Some(ref script_setup) = descriptor.script_setup {
                let isolate = art_script_setup_isolated(script_setup);
                let mut script_doc = generate_art_script_setup_virtual_doc(
                    base_uri,
                    script_setup.content.as_ref(),
                    script_setup.loc.start,
                    art_desc.variants.len(),
                    isolate,
                    generic.as_ref(),
                );
                script_doc.uri = vize_shared_lib::cstr!("{base_uri}.__script_setup.ts").to_string();
                docs.script_setup = Some(script_doc);
            }
            if let Some(ref script) = descriptor.script {
                let mut script_gen = ScriptCodeGenerator::new();
                let mut script_doc = script_gen.generate(script, false);
                script_doc.uri = vize_shared_lib::cstr!("{base_uri}.__script.ts").to_string();
                docs.script = Some(script_doc);
            }
        }

        super::art_template_context::attach(&mut docs);

        self.cache_virtual_docs(uri, revision, docs);
        if authored_domain {
            self.publish_occurrences(uri, content, revision, config, facts);
        } else {
            self.publish_legacy_occurrences(uri, content, revision, config);
        }
    }

    /// Cache presence only; never produces the documents of an open revision.
    #[cfg(feature = "native")]
    pub(crate) fn has_virtual_docs(&self, uri: &Url) -> bool {
        self.virtual_docs_cache.contains_key(uri)
    }

    /// Owned snapshot of a document's cached virtual documents: an `Arc` clone,
    /// never a `DashMap` shard guard, so nothing stays locked after it returns.
    ///
    /// Load-bearing, not a style choice (#3377). `vize lsp` drives tower-lsp on
    /// one `block_on` thread while `Server::serve` polls up to four queued
    /// messages concurrently, so a handler suspended at an `.await` and a
    /// `didOpen`/`didChange`/`didClose` write share that thread. A suspended
    /// handler still holding a shard read guard — as [`crate::ide::IdeContext`]
    /// used to across the hover, completion, definition, references and rename
    /// awaits — parks [`Self::update_virtual_docs`] in `parking_lot` on the
    /// shard write lock, and the only thread that could poll the reader into
    /// releasing it is the parked one: a permanent, silent server hang. #3373
    /// removed the same shape from the open-document store, see
    /// [`crate::document::DocumentStore::text`]. The `Arc` keeps the cost at a
    /// refcount bump instead of cloning every virtual document per request.
    ///
    /// A cached snapshot from an older open revision is a miss. Pending
    /// notification work can be produced here before returning current facts.
    pub fn get_virtual_docs(&self, uri: &Url) -> Option<Arc<VirtualDocuments>> {
        self.cached_virtual_docs(uri).or_else(|| {
            self.prepare_virtual_docs(uri);
            self.cached_virtual_docs(uri)
        })
    }

    /// Continue a cache miss observed after position classification. Claim
    /// production only if the captured owner is still current. A different or
    /// missing owner goes through the full getter before any claim, so a valid
    /// newer publication is never needlessly replaced by this stale request.
    #[cfg(feature = "native")]
    fn get_virtual_docs_after_position_miss(
        &self,
        uri: &Url,
        revision: &crate::document::CapturedDocumentRevision<'_>,
    ) -> Option<Arc<VirtualDocuments>> {
        let content = {
            let document = self.documents.get(uri);
            match document {
                Some(document)
                    if revision.matches(std::num::NonZeroU64::new(document.revision())) =>
                {
                    Some(
                        document
                            .claim_production(document.revision())
                            .then(|| document.text_snapshot()),
                    )
                }
                _ => None,
            }
        };
        let Some(content) = content else {
            return self.get_virtual_docs(uri);
        };
        if let Some(content) = content {
            self.update_virtual_docs(uri, &content);
        }
        self.cached_virtual_docs(uri)
    }

    /// Remove cached virtual documents when a document is closed.
    pub fn remove_virtual_docs(&self, uri: &Url) {
        self.open_imports.remove(uri);
        self.virtual_docs_cache.remove(uri);
        self.binding_occurrences.remove(uri);
    }

    /// Clear all cached virtual documents.
    pub fn clear_virtual_docs(&self) {
        self.open_imports.clear();
        self.virtual_docs_cache.clear();
        self.binding_occurrences.clear();
    }

    /// Cache of parsed imported-component metadata, keyed by resolved path.
    /// Used by template completion to avoid re-parsing imported components on
    /// every keystroke. Callers handle staleness via the entry's file stamp.
    pub(crate) fn component_metadata_cache(
        &self,
    ) -> &DashMap<PathBuf, crate::ide::completion::template::CachedComponentMetadata> {
        &self.component_metadata_cache
    }
}
