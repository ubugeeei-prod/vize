//! Input options and generated output shared by canonical Vue projections.

use super::super::{DiagnosticRoute, setup_props::RuntimePropResolveCache};
use crate::{
    batch::Diagnostic,
    virtual_ts::{ComponentHelperModule, VirtualTsCheckOptions},
};
use vize_atelier_core::TemplateSyntaxMode;
use vize_carton::{String as CompactString, config::VueVersion};

pub(in crate::batch::virtual_project) struct GeneratedVueFile {
    pub(in crate::batch::virtual_project) diagnostic_route: DiagnosticRoute,
    pub(in crate::batch::virtual_project) code: CompactString,
    pub(in crate::batch::virtual_project) mappings: Vec<crate::virtual_ts::VizeMapping>,
    /// Row-aligned producer feature ownership. Style diagnostics may append
    /// ordinary rows after this prefix; JSX shifts coordinates without reordering.
    pub(in crate::batch::virtual_project) mapping_meta: Vec<crate::virtual_ts::ProjectionMeta>,
    /// Prepared before mapping the reporting signature; reused by the mapper
    /// so generated diagnostic ownership never needs a second parse or scan.
    pub(in crate::batch::virtual_project) generic_copies:
        Option<super::generic_attribute::GenericCopies>,
    pub(in crate::batch::virtual_project) semantic_links: Vec<crate::virtual_ts::VizeSemanticLink>,
    pub(in crate::batch::virtual_project) prop_default_key_links:
        Vec<crate::virtual_ts::VizeSemanticLink>,
    pub(in crate::batch::virtual_project) diagnostics: Vec<Diagnostic>,
    /// Whether a projected script block has a syntax error.
    pub(in crate::batch::virtual_project) script_syntax_error: bool,
    /// The module is JavaScript, with its types in JSDoc.
    pub(in crate::batch::virtual_project) javascript: bool,
    /// Its module literals, when the rewrite that wrote it found them all.
    pub(in crate::batch::virtual_project) module_syntax:
        Option<crate::batch::import_rewriter::ModuleRewriteSyntax>,
    pub(in crate::batch::virtual_project) typed_router_import: bool,
    pub(in crate::batch::virtual_project) empty_module_exports: bool,
    /// Every authored named export when the SFC's export set is provable.
    pub(in crate::batch::virtual_project) module_exports:
        Option<Box<[vize_semantic::script_parser::AuthoredModuleExport]>>,
}

#[derive(Clone, Copy)]
pub(in crate::batch::virtual_project) struct VueCodegenOptions<'a> {
    pub(in crate::batch::virtual_project) diagnostic_ownership:
        Option<&'a crate::virtual_ts::diagnostic_ownership::DiagnosticOwnershipCollector>,
    pub(in crate::batch::virtual_project) check_options: VirtualTsCheckOptions,
    pub(in crate::batch::virtual_project) typed_router:
        Option<super::super::typed_router::Config<'a>>,
    pub(in crate::batch::virtual_project) preserve_unused_diagnostics: bool,
    /// The project type-checks JavaScript (`checkJs`).
    pub(in crate::batch::virtual_project) check_javascript: bool,
    pub(in crate::batch::virtual_project) configured_global_template_ref:
        crate::virtual_ts::TemplateRefOwnership,
    pub(in crate::batch::virtual_project) options_api: bool,
    pub(in crate::batch::virtual_project) preserve_authored_component: bool,
    /// Editor requests retain script mappings while an unusable template is omitted.
    pub(in crate::batch::virtual_project) preserve_script_on_template_error: bool,
    pub(in crate::batch::virtual_project) component_name: Option<&'a str>,
    pub(in crate::batch::virtual_project) template_use_navigation: bool,
    /// Type-only module that owns expensive component-attribute aliases for
    /// standalone Content Mapper output.
    pub(in crate::batch::virtual_project) external_component_attrs_module:
        Option<ComponentHelperModule>,
    pub(in crate::batch::virtual_project) preserve_event_navigation: bool,
    /// Remove editor-only prop and event navigation from diagnostics-only output.
    pub(in crate::batch::virtual_project) omit_navigation_references: bool,
    pub(in crate::batch::virtual_project) legacy_vue2: bool,
    pub(in crate::batch::virtual_project) dialect: VueVersion,
    pub(in crate::batch::virtual_project) template_syntax: TemplateSyntaxMode,
    pub(in crate::batch::virtual_project) experimental_in_tag_comments: bool,
    pub(in crate::batch::virtual_project) experimental_patterned_template: bool,
    pub(in crate::batch::virtual_project) experimental_strict_slot_children: bool,
    /// Hoist shared helpers to the project ambient `.d.ts`. Both batch and
    /// editor projects materialize that file beside their generated config.
    pub(in crate::batch::virtual_project) hoist_shared_preamble: bool,
    /// Keep component prop ownership aliases local to editor modules.
    pub(in crate::batch::virtual_project) local_component_ownership_helpers: bool,
    /// Keep configured auto-import declarations in this generated module.
    /// Batch projects materialize them once in their shared ambient file;
    /// standalone content mappers have no such file and must retain them.
    pub(in crate::batch::virtual_project) inline_auto_import_stubs: bool,
    /// Content-mapper transforms can run outside Vite projects.
    pub(in crate::batch::virtual_project) omit_vite_client_reference: bool,
    /// The module is parsed as TSX; authored `.ts` syntax is kept valid there.
    pub(in crate::batch::virtual_project) tsx_module: bool,
    /// Generate a JavaScript module: the project's options admit one and the
    /// script is JavaScript with JSDoc tags.
    pub(in crate::batch::virtual_project) javascript_module: bool,
    /// Export the private types of a JavaScript module under names with this
    /// key, for a host that writes declaration files.
    pub(in crate::batch::virtual_project) declaration_key: Option<u32>,
    /// Batch generation can share imported runtime prop/default resolution
    /// across rayon workers. Document/content-mapper callers use a per-file
    /// cache to avoid keeping stale source-derived state.
    pub(in crate::batch::virtual_project) runtime_prop_resolve_cache:
        Option<&'a RuntimePropResolveCache>,
}
