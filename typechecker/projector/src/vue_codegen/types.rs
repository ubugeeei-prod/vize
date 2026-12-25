//! Input options and generated output shared by canonical Vue projections.

use super::super::{diagnostic_route::DiagnosticRoute, setup_props::RuntimePropResolveCache};
use crate::{
    diagnostics::Diagnostic,
    virtual_ts::{ComponentHelperModule, VirtualTsCheckOptions},
};
use vize_atelier_core::TemplateSyntaxMode;
use vize_carton::{String as CompactString, config::VueVersion};

pub struct GeneratedVueFile {
    pub diagnostic_route: DiagnosticRoute,
    pub code: CompactString,
    pub mappings: Vec<crate::virtual_ts::VizeMapping>,
    /// Row-aligned producer feature ownership. Style diagnostics may append
    /// ordinary rows after this prefix; JSX shifts coordinates without reordering.
    pub mapping_meta: Vec<crate::virtual_ts::ProjectionMeta>,
    /// Prepared before mapping the reporting signature; reused by the mapper
    /// so generated diagnostic ownership never needs a second parse or scan.
    pub generic_copies: Option<super::generic_attribute::GenericCopies>,
    pub semantic_links: Vec<crate::virtual_ts::VizeSemanticLink>,
    pub prop_default_key_links: Vec<crate::virtual_ts::VizeSemanticLink>,
    pub diagnostics: Vec<Diagnostic>,
    /// Whether a projected script block has a syntax error.
    pub script_syntax_error: bool,
    /// The module is JavaScript, with its types in JSDoc.
    pub javascript: bool,
    /// Its module literals, when the rewrite that wrote it found them all.
    pub module_syntax: Option<crate::import_syntax::ModuleRewriteSyntax>,
    pub typed_router_import: bool,
    pub empty_module_exports: bool,
    /// Every authored named export when the SFC's export set is provable.
    pub module_exports: Option<Box<[vize_semantic::script_parser::AuthoredModuleExport]>>,
}

#[derive(Clone, Copy)]
pub struct VueCodegenOptions<'a> {
    pub diagnostic_ownership:
        Option<&'a crate::virtual_ts::diagnostic_ownership::DiagnosticOwnershipCollector>,
    pub check_options: VirtualTsCheckOptions,
    pub typed_router: Option<super::super::typed_router::Config<'a>>,
    pub preserve_unused_diagnostics: bool,
    /// The project type-checks JavaScript (`checkJs`).
    pub check_javascript: bool,
    pub configured_global_template_ref: crate::virtual_ts::TemplateRefOwnership,
    pub options_api: bool,
    pub preserve_authored_component: bool,
    /// Editor requests retain script mappings while an unusable template is omitted.
    pub preserve_script_on_template_error: bool,
    pub component_name: Option<&'a str>,
    pub template_use_navigation: bool,
    /// Type-only module that owns expensive component-attribute aliases for
    /// standalone Content Mapper output.
    pub external_component_attrs_module: Option<ComponentHelperModule>,
    pub preserve_event_navigation: bool,
    /// Remove editor-only prop and event navigation from diagnostics-only output.
    pub omit_navigation_references: bool,
    pub legacy_vue2: bool,
    pub dialect: VueVersion,
    pub template_syntax: TemplateSyntaxMode,
    pub experimental_in_tag_comments: bool,
    pub experimental_patterned_template: bool,
    pub experimental_strict_slot_children: bool,
    /// Hoist shared helpers to the project ambient `.d.ts`. Both batch and
    /// editor projects materialize that file beside their generated config.
    pub hoist_shared_preamble: bool,
    /// Keep component prop ownership aliases local to editor modules.
    pub local_component_ownership_helpers: bool,
    /// Keep configured auto-import declarations in this generated module.
    /// Batch projects materialize them once in their shared ambient file;
    /// standalone content mappers have no such file and must retain them.
    pub inline_auto_import_stubs: bool,
    /// Content-mapper transforms can run outside Vite projects.
    pub omit_vite_client_reference: bool,
    /// The module is parsed as TSX; authored `.ts` syntax is kept valid there.
    pub tsx_module: bool,
    /// Generate a JavaScript module: the project's options admit one and the
    /// script is JavaScript with JSDoc tags.
    pub javascript_module: bool,
    /// Export the private types of a JavaScript module under names with this
    /// key, for a host that writes declaration files.
    pub declaration_key: Option<u32>,
    /// Batch generation can share imported runtime prop/default resolution
    /// across rayon workers. Document/content-mapper callers use a per-file
    /// cache to avoid keeping stale source-derived state.
    pub runtime_prop_resolve_cache: Option<&'a RuntimePropResolveCache>,
}
