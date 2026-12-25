//! Builds an owned [`RegisteredFile`] so SFC/template parsing and virtual-TS generation can run
//! across rayon workers without shared `&mut` state.

use std::borrow::Cow;
use std::path::{Path, PathBuf};

use oxc_span::SourceType;
use vize_carton::{FxHashSet, String as CompactString, ToCompactString, cstr, profile};

use vize_compiler_sfc::{SfcParseOptions, parse_sfc};

use crate::batch::Diagnostic;
use crate::batch::declaration_path::is_declaration_file;
use crate::batch::error::{CorsaError, CorsaResult};
use crate::batch::import_rewriter::{
    ImportRewriter, ModuleRewriteSyntax, ReplacedLiterals, RewriteSyntaxMode, SyntaxRewrite,
};
use crate::batch::source_map::{CompositeSourceMap, SfcSourceMap};
use crate::virtual_ts::VizeMapping;

mod context;
mod css_modules;
mod script_build;
mod source_content;
pub(super) use super::paths::{mirrored_source_path, source_type_for_path};
pub(super) use context::{ScriptBuildContext, VirtualBuildContext};
pub(super) use css_modules::{
    css_module_block_type, style_scoped_class_names, virtual_ts_options_for_descriptor,
};
pub(super) use script_build::build_script_registered_file;
pub(super) use source_content::retain_source_content;

use super::VirtualFile;
use super::diagnostics::collect_sfc_block_ranges;
use super::javascript_sfc::{
    descriptor_is_javascript, descriptor_is_unchecked_javascript, has_authored_javascript_twin,
    is_jsdoc_javascript,
};
pub(super) use super::javascript_sfc::{descriptor_uses_jsx_script, prepare_script_blocks};
use super::jsx_build::build_jsx_registered_file;
use super::passthrough::collect_passthrough_modules;
use super::vue_codegen::{GeneratedVueFile, VueCodegenOptions, generate_vue_virtual_ts};

pub(super) const VUE_JSX_REFERENCE_DIRECTIVE: &str = "/// <reference types=\"vue/jsx\" />\n";

/// Result of building a virtual file for a registered path, owned and
/// independent of any `&mut VirtualProject` so it can be produced in parallel.
pub(super) struct RegisteredFile {
    pub(super) diagnostic_route: super::DiagnosticRoute,
    pub(super) file: VirtualFile,
    pub(super) extra_virtual_files: Vec<VirtualFile>,
    /// Original source text as registered, retained for offset<->line/col
    /// mapping without a disk re-read. Stored on the project, not the public
    /// `VirtualFile`.
    /// Authored bytes when they differ from `file.content`. Identity scripts
    /// read the materialized buffer directly instead of retaining a duplicate.
    pub(super) original_content: Option<CompactString>,
    /// Whether editor module resolution reads this file's pre-rewrite text.
    pub(super) pre_rewrite_code: bool,
    /// Authored `.vue.ts` literals whose generated spelling collides with an
    /// SFC mirror. Final graph passes must keep these on TypeScript's authored
    /// resolution path even though the containing document is generated Vue
    /// TypeScript.
    pub(super) authored_vue_ts_specifiers: FxHashSet<CompactString>,
    pub(super) passthrough_files: Vec<(PathBuf, PathBuf)>,
    pub(super) diagnostics: Vec<Diagnostic>,
    /// SFC whose script block is JavaScript: TypeScript diagnostics on it are
    /// reportable only under `checkJs` (see `javascript_sfc`, #3322).
    pub(super) unchecked_javascript: bool,
    pub(super) typed_router_import: bool,
    pub(super) empty_module_exports: bool,
    pub(super) module_exports: Option<Box<[vize_semantic::script_parser::AuthoredModuleExport]>>,
    pub(super) star_projection: Option<super::star_exports::StarProjection>,
    /// Exact module edges already collected by the initial identity-script
    /// rewrite parse. Reachability consumes this once instead of cloning and
    /// parsing the same source again.
    pub(super) dependency_syntax_facts: Option<DependencySyntaxFacts>,
    /// The batch registration's import-rewrite parse of the text module
    /// resolution reads. Reachability and the final import rewrite replay it
    /// for byte-identical text instead of parsing the projection again.
    pub(super) rewrite_syntax: Option<ModuleRewriteSyntax>,
    /// A template that leaves `checkUnknownProps` off: vue-tsc declares its
    /// props fallback for such a file (#11628).
    pub(super) props_fallback: bool,
}

#[derive(Debug, PartialEq, Eq)]
pub(super) struct DependencySyntaxFacts {
    pub(super) source_bytes: usize,
    pub(super) occurrences: Box<[crate::batch::import_rewriter::ModuleSpecifierSpan]>,
    pub(super) references: Box<[CompactString]>,
}

pub(super) fn build_registered_file(
    path: &Path,
    content: Cow<'_, str>,
    context: VirtualBuildContext<'_>,
) -> CorsaResult<RegisteredFile> {
    if path.extension().and_then(|extension| extension.to_str()) == Some("vue") {
        return build_vue_registered_file(path, content, context);
    }

    if is_declaration_file(path) {
        return build_script_registered_file(
            path,
            content,
            SourceType::ts(),
            context.script_context(),
        );
    }

    // Opt-in Vize JSX/TSX type-checking (#1497). Only when the user explicitly
    // enabled `typeChecker.jsxTypecheck`: otherwise `.jsx`/`.tsx` is passed to
    // TypeScript verbatim (React passthrough) by the script path below.
    if context.jsx_typecheck
        && let Some(name) = path.file_name().and_then(|name| name.to_str())
        && (name.ends_with(".tsx")
            // Without `allowJs` a `.jsx` module is outside the program, like
            // `.js`. An open editor document still answers hover.
            || name.ends_with(".jsx")
                && (context.source_policy.allows_javascript()
                    || context.editor_document_options.is_some()))
    {
        return build_jsx_registered_file(path, content, context);
    }

    let source_type = source_type_for_path(path).ok_or_else(|| CorsaError::PathError {
        path: path.to_path_buf(),
    })?;
    build_script_registered_file(path, content, source_type, context.script_context())
}

pub(super) fn build_vue_registered_file(
    path: &Path,
    source: Cow<'_, str>,
    context: VirtualBuildContext<'_>,
) -> CorsaResult<RegisteredFile> {
    let authored_content = source.as_ref();
    let authored = crate::authored_sfc::AuthoredSfc::new(authored_content);
    let content = authored.analyzed();
    let descriptor = profile!(
        "canon.sfc.parse",
        parse_sfc(
            content,
            SfcParseOptions {
                filename: path.to_string_lossy().to_compact_string(),
                ..Default::default()
            },
        )
        .map_err(|error| CorsaError::SfcParse(error.message.to_compact_string()))
    )?;
    let module_sources_known =
        vize_compiler_sfc::croquis::descriptor_module_sources_are_known(&descriptor);
    let descriptor = prepare_script_blocks(descriptor);

    let use_tsx_virtual = descriptor_uses_jsx_script(&descriptor);
    // Options API codegen gives a normal script a typed component surface,
    // including the normal block in a mixed normal/setup SFC. Match the
    // generator's Vue 2 mode; a setup-only JS block retains allowJs membership.
    let typed_options_projection = descriptor.script.is_some()
        && (context.options_api
            || context.legacy_vue2
            || matches!(
                context.dialect,
                vize_carton::config::VueVersion::V2 | vize_carton::config::VueVersion::V2_7
            ));
    let denied_javascript = context.editor_document_options.is_none()
        && !context.source_policy.resolves_javascript_imports()
        && !typed_options_projection
        && descriptor_is_javascript(&descriptor)
        && (context.source_policy.explicitly_denies_javascript()
            || descriptor_is_unchecked_javascript(&descriptor));
    let javascript_module = context.source_policy.allows_javascript()
        && context.editor_document_options.is_none()
        && is_jsdoc_javascript(context.canonical_path.unwrap_or(path), &descriptor)
        && !has_authored_javascript_twin(path, context.canonical_path);
    let generated = profile!(
        "canon.vue.virtual_ts",
        generate_vue_virtual_ts(
            path,
            content,
            &descriptor,
            context.virtual_ts_options,
            VueCodegenOptions {
                diagnostic_ownership: None,
                check_options: context.virtual_ts_check_options,
                typed_router: context.typed_router,
                preserve_unused_diagnostics: context.preserve_unused_diagnostics,
                check_javascript: context.source_policy.checks_javascript(),
                configured_global_template_ref: context.configured_global_template_ref,
                options_api: context.options_api,
                // Batch check/declaration codegen must keep the authored
                // default export so Options API instance members survive
                // `InstanceType<typeof Component>` (#4010).
                preserve_authored_component: context.editor_document_options.is_none(),
                preserve_script_on_template_error: context.editor_document_options.is_some(),
                component_name: None,
                template_use_navigation: false,
                external_component_attrs_module: None,
                preserve_event_navigation: context
                    .editor_document_options
                    .is_some_and(|options| options.preserve_event_navigation),
                // A JavaScript module spells these as JSDoc, which costs more to
                // parse, and only an editor asks for them.
                omit_navigation_references: javascript_module,
                legacy_vue2: context.legacy_vue2,
                dialect: context.dialect,
                template_syntax: context.template_syntax,
                experimental_in_tag_comments: context.experimental_in_tag_comments,
                experimental_patterned_template: context.experimental_patterned_template,
                experimental_strict_slot_children: context.experimental_strict_slot_children,
                hoist_shared_preamble: context.hoist_shared_preamble,
                local_component_ownership_helpers: context.editor_document_options.is_some()
                    && context.hoist_shared_preamble,
                inline_auto_import_stubs: false,
                omit_vite_client_reference: false,
                tsx_module: use_tsx_virtual,
                declaration_key: None,
                javascript_module,
                runtime_prop_resolve_cache: context.runtime_prop_resolve_cache,
            },
        )
    )?;
    let GeneratedVueFile {
        diagnostic_route,
        generic_copies: _,
        script_syntax_error: _,
        javascript,
        module_syntax,
        mut code,
        mut mappings,
        mapping_meta,
        mut semantic_links,
        mut prop_default_key_links,
        mut diagnostics,
        typed_router_import,
        empty_module_exports,
        module_exports,
    } = generated;
    let (source_type, suffix) = match (denied_javascript, javascript, use_tsx_virtual) {
        (true, _, true) => (SourceType::tsx(), ".__vize_javascript__.tsx"),
        (true, _, false) => (SourceType::ts(), ".__vize_javascript__.ts"),
        (_, true, true) => (SourceType::jsx(), ".jsx"),
        (_, true, false) => (SourceType::jsx(), ".js"),
        (_, _, true) => (SourceType::tsx(), ".tsx"),
        (_, _, false) => (SourceType::ts(), ".ts"),
    };
    if use_tsx_virtual {
        prepend_vue_jsx_reference(
            &mut code,
            &mut mappings,
            &mut semantic_links,
            &mut prop_default_key_links,
        );
    }
    authored.remap_mappings(&mut mappings);
    for diagnostic in &mut diagnostics {
        (diagnostic.line, diagnostic.column) =
            authored.to_authored_line_column(diagnostic.line, diagnostic.column);
    }
    for error in authored.preprocessing_errors() {
        let (line, column) =
            vize_shared_lib::line_index::offset_to_line_col(authored_content, error.start as usize);
        diagnostics.push(Diagnostic {
            file: path.to_path_buf(),
            line,
            column,
            message: error.message.into(),
            code: None,
            severity: 1,
            block_type: Some(crate::batch::SfcBlockType::Template),
        });
    }
    let SyntaxRewrite {
        result: rewritten,
        stars,
        syntax: rewrite_syntax,
        replaced,
        ..
    } = profile!(
        "canon.import.rewrite.vue",
        context
            .rewriter
            .rewrite_generated_for_virtual_project_with_captured_stars(
                &code,
                source_type,
                (context.project_root, context.virtual_root),
                path.parent(),
                crate::batch::import_rewriter::VirtualProjectRewriteOptions {
                    preserve_relative_declarations: context.preserve_relative_declarations,
                    mirrorable_project_files: context.mirrorable_project_files,
                    alias_rewrite_policy: context.alias_rewrite_policy,
                    module_resolver: None,
                },
                module_syntax.map_or(RewriteSyntaxMode::Retain, RewriteSyntaxMode::Adopt),
            )
    );
    let authored_vue_ts_specifiers = authored_vue_ts_alias_specifiers(
        context.rewriter,
        &code,
        &rewritten.code,
        source_type,
        rewrite_syntax.as_ref(),
        &replaced,
    );
    let star_projection = super::star_exports::StarProjection::from_rewrite(&rewritten, stars);
    let rewrote_literals =
        rewritten.source_map != crate::batch::import_rewriter::ImportSourceMap::empty();
    let preserve_module_source = !context.source_policy.allows_javascript() && rewrote_literals;
    let pre_rewrite_code = context.editor_document_options.is_some()
        || context.jsx_typecheck
        || preserve_module_source;
    // Later passes read the pre-rewrite text, or the materialized text when it
    // is the same bytes; only a batch registration keeps the parse for them.
    let rewrite_syntax = rewrite_syntax.filter(|_| {
        context.editor_document_options.is_none() && (pre_rewrite_code || !rewrote_literals)
    });
    let mut projection = crate::virtual_ts::ProjectionMapping::from_parts(mappings, semantic_links);
    projection.restore_row_metadata(mapping_meta);
    projection.set_prop_default_key_links(prop_default_key_links);
    let source_map = CompositeSourceMap::new_vue(
        SfcSourceMap::from_projection(
            projection,
            authored.remap_block_ranges(collect_sfc_block_ranges(&descriptor)),
        ),
        rewritten.source_map,
    );
    let virtual_path = virtual_vue_path(
        (context.project_root, context.virtual_root),
        path,
        context.canonical_path,
        suffix,
    )?;
    let extra_virtual_files = if suffix == ".tsx" {
        vec![build_tsx_vue_import_shim(
            context.project_root,
            context.virtual_root,
            path,
            context.canonical_path,
            &virtual_path,
        )?]
    } else {
        Vec::new()
    };

    Ok(RegisteredFile {
        diagnostic_route,
        star_projection,
        props_fallback: !super::vue_compiler_comments::apply(
            content,
            context.virtual_ts_check_options,
        )
        .check_unknown_props,
        file: VirtualFile {
            content: rewritten.code,
            source_map,
            original_path: path.to_path_buf(),
            virtual_path,
        },
        extra_virtual_files,
        pre_rewrite_code,
        authored_vue_ts_specifiers,
        passthrough_files: collect_passthrough_modules(
            path,
            authored_content,
            context.project_root,
            context.virtual_root,
            context.passthrough_probes(),
        ),
        diagnostics,
        unchecked_javascript: denied_javascript || descriptor_is_unchecked_javascript(&descriptor),
        typed_router_import,
        empty_module_exports: empty_module_exports && module_sources_known,
        module_exports: module_exports.filter(|_| module_sources_known),
        original_content: Some(retain_source_content(source)),
        dependency_syntax_facts: None,
        rewrite_syntax,
    })
}

/// Authored `.vue.ts` literals whose rewrite carries the alias sentinel: the
/// specifiers of the rewritten projection that end with it. The rewrite's own
/// parse and the literals it replaced name them exactly; the rewritten text
/// is parsed only when that parse recovered from a fatal error.
fn authored_vue_ts_alias_specifiers(
    rewriter: &ImportRewriter,
    code: &str,
    rewritten: &str,
    source_type: SourceType,
    syntax: Option<&ModuleRewriteSyntax>,
    replaced: &ReplacedLiterals,
) -> FxHashSet<CompactString> {
    let alias = |specifier: &str| {
        specifier
            .strip_suffix(crate::batch::AUTHORED_VUE_TS_ALIAS_SENTINEL)
            .map(CompactString::from)
    };
    if let Some(specifiers) = syntax.and_then(|syntax| syntax.rewritten_specifiers(code, replaced))
    {
        return specifiers.filter_map(alias).collect();
    }
    rewriter
        .collect_all_specifiers(rewritten, source_type)
        .iter()
        .filter_map(|specifier| alias(specifier))
        .collect()
}

pub(super) fn prepend_vue_jsx_reference(
    code: &mut CompactString,
    mappings: &mut [VizeMapping],
    semantic_links: &mut [crate::virtual_ts::VizeSemanticLink],
    prop_default_key_links: &mut [crate::virtual_ts::VizeSemanticLink],
) {
    if code.starts_with(VUE_JSX_REFERENCE_DIRECTIVE) {
        return;
    }
    let offset = VUE_JSX_REFERENCE_DIRECTIVE.len();
    let mut prefixed = CompactString::with_capacity(offset + code.len());
    prefixed.push_str(VUE_JSX_REFERENCE_DIRECTIVE);
    prefixed.push_str(code.as_str());
    *code = prefixed;
    for mapping in mappings {
        mapping.gen_range.start += offset;
        mapping.gen_range.end += offset;
        for sub_span in &mut mapping.sub_spans {
            sub_span.gen_range.start += offset;
            sub_span.gen_range.end += offset;
        }
    }
    for link in semantic_links.iter_mut().chain(prop_default_key_links) {
        link.shift_generated_ranges(offset);
    }
}

pub(super) fn mirrored_virtual_path(
    project_root: &Path,
    virtual_root: &Path,
    path: &Path,
) -> CorsaResult<PathBuf> {
    let canonical = vize_carton::path::canonicalize_non_verbatim(path);
    mirrored_canonical_virtual_path(project_root, virtual_root, &canonical)
}

/// [`mirrored_virtual_path`] of a path the caller has already canonicalized.
pub(super) fn mirrored_canonical_virtual_path(
    project_root: &Path,
    virtual_root: &Path,
    canonical: &Path,
) -> CorsaResult<PathBuf> {
    if let Ok(relative) = canonical.strip_prefix(project_root) {
        return Ok(virtual_root.join(relative));
    }
    // Out-of-root files land in the external escape subtree (#3887).
    super::external_mirror::external_mirror_path(virtual_root, canonical)
}

pub(super) fn build_tsx_vue_import_shim(
    project_root: &Path,
    virtual_root: &Path,
    path: &Path,
    canonical: Option<&Path>,
    target_path: &Path,
) -> CorsaResult<VirtualFile> {
    let shim_path = virtual_vue_path((project_root, virtual_root), path, canonical, ".ts")?;
    let target_name = target_path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| CorsaError::PathError {
            path: path.to_path_buf(),
        })?;
    let content = cstr!(
        "export {{ default }} from \"./{target_name}\";\nexport * from \"./{target_name}\";\n"
    );

    Ok(VirtualFile {
        content,
        source_map: CompositeSourceMap::empty(),
        original_path: shim_path.clone(),
        virtual_path: shim_path,
    })
}

fn virtual_vue_path(
    roots: (&Path, &Path),
    path: &Path,
    canonical: Option<&Path>,
    suffix: &str,
) -> CorsaResult<PathBuf> {
    let mut virtual_path = mirrored_source_path(roots, path, canonical)?;
    let file_name = virtual_path
        .file_name()
        .and_then(|name| name.to_str())
        .map(|name| cstr!("{name}{suffix}"))
        .ok_or_else(|| CorsaError::PathError {
            path: path.to_path_buf(),
        })?;
    virtual_path.set_file_name(file_name.as_str());
    Ok(virtual_path)
}
