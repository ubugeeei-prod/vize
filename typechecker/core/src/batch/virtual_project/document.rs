//! Single-document Vue virtual TS generation for editor/socket paths.

use std::path::Path;

use oxc_span::SourceType;
use vize_atelier_core::TemplateSyntaxMode;
use vize_carton::{String as CompactString, ToCompactString};
use vize_compiler_sfc::{SfcParseOptions, parse_sfc};
use vize_typechecker_projector::jsx_reference::prepend_vue_jsx_reference;

use crate::batch::error::{CorsaError, CorsaResult};
use crate::batch::import_rewriter::{ImportRewriter, ImportSourceMap};
use crate::virtual_ts::{ProjectionMapping, VirtualTsCheckOptions, VirtualTsOptions};

use super::build::descriptor_uses_jsx_script;
use super::vue_codegen::{GeneratedVueFile, VueCodegenOptions, generate_vue_virtual_ts};

/// Rewritten virtual TypeScript for a single in-memory `.vue` document.
pub struct VueDocumentVirtualTs {
    /// `.vue.ts` source after `.vue -> .vue.ts` import rewriting.
    pub code: CompactString,
    /// Generated source before import rewriting, used for sibling overlays.
    pub pre_rewrite_code: CompactString,
    /// Span links and semantic links in pre-rewrite generated TS coordinates.
    pub mapping: ProjectionMapping,
    /// Source map for `.vue -> .vue.ts` import rewrites.
    pub import_source_map: ImportSourceMap,
    /// Source type used for parsing the generated virtual document.
    pub source_type: SourceType,
    /// Suffix appended to the original `.vue` URI/path for socket-mode Corsa.
    pub virtual_suffix: &'static str,
}

/// Vue single-document generation options used by editor/socket callers.
#[derive(Clone, Copy, Debug)]
pub struct VueDocumentVirtualTsOptions {
    pub options_api: bool,
    pub legacy_vue2: bool,
    pub experimental_patterned_template: bool,
    pub preserve_event_navigation: bool,
    pub configured_global_template_ref: bool,
    /// A named `useTemplateRef` import from `#imports` is Vue's: the project
    /// maps the alias to a module that re-exports Vue's (Nuxt's manifest).
    pub imports_alias_template_ref: bool,
    pub dialect: vize_carton::config::VueVersion,
    pub preserve_missing_vue_diagnostics: bool,
}

impl Default for VueDocumentVirtualTsOptions {
    fn default() -> Self {
        Self {
            options_api: false,
            legacy_vue2: false,
            experimental_patterned_template: false,
            preserve_event_navigation: false,
            configured_global_template_ref: false,
            imports_alias_template_ref: false,
            dialect: vize_carton::config::VueVersion::default(),
            preserve_missing_vue_diagnostics: true,
        }
    }
}

/// Generate the rewritten virtual TypeScript for one in-memory `.vue` document.
pub fn generate_vue_document_virtual_ts(
    path: &Path,
    content: &str,
    options: &VirtualTsOptions,
    rewriter: &ImportRewriter,
    hoist_shared_preamble: bool,
) -> CorsaResult<VueDocumentVirtualTs> {
    generate_vue_document_virtual_ts_with_options(
        path,
        content,
        options,
        rewriter,
        hoist_shared_preamble,
        VueDocumentVirtualTsOptions::default(),
    )
}

pub fn generate_vue_document_virtual_ts_with_options(
    path: &Path,
    content: &str,
    virtual_ts_options: &VirtualTsOptions,
    rewriter: &ImportRewriter,
    hoist_shared_preamble: bool,
    options: VueDocumentVirtualTsOptions,
) -> CorsaResult<VueDocumentVirtualTs> {
    generate_vue_document_virtual_ts_with_options_and_alias_resolver(
        path,
        content,
        virtual_ts_options,
        rewriter,
        hoist_shared_preamble,
        options,
        None,
    )
}

pub fn generate_vue_document_virtual_ts_with_options_and_alias_resolver(
    path: &Path,
    content: &str,
    options: &VirtualTsOptions,
    rewriter: &ImportRewriter,
    hoist_shared_preamble: bool,
    document_options: VueDocumentVirtualTsOptions,
    alias_resolver: Option<crate::batch::import_rewriter_alias::AliasSpecifierResolver<'_>>,
) -> CorsaResult<VueDocumentVirtualTs> {
    let authored = crate::authored_sfc::AuthoredSfc::new(content);
    if let Some(error) = authored.preprocessing_errors().next() {
        return Err(CorsaError::SfcParse(error.message.into()));
    }
    let content = authored.analyzed();
    let descriptor = parse_sfc(
        content,
        SfcParseOptions {
            filename: path.to_string_lossy().to_compact_string(),
            ..Default::default()
        },
    )
    .map_err(|error| CorsaError::SfcParse(error.message.to_compact_string()))?;

    let use_tsx_virtual = descriptor_uses_jsx_script(&descriptor);
    let source_type = if use_tsx_virtual {
        SourceType::tsx()
    } else {
        SourceType::ts()
    };
    let GeneratedVueFile {
        mut code,
        mut mappings,
        mapping_meta,
        mut semantic_links,
        mut prop_default_key_links,
        ..
    } = generate_vue_virtual_ts(
        path,
        content,
        &descriptor,
        options,
        VueCodegenOptions {
            diagnostic_ownership: None,
            check_options: VirtualTsCheckOptions::default(),
            typed_router: None,
            preserve_unused_diagnostics: false,
            check_javascript: false,
            configured_global_template_ref: crate::virtual_ts::TemplateRefOwnership {
                global: document_options.configured_global_template_ref,
                imports_alias: document_options.imports_alias_template_ref,
            },
            options_api: document_options.options_api,
            preserve_authored_component: false,
            preserve_script_on_template_error: true,
            component_name: None,
            template_use_navigation: false,
            external_component_attrs_module: None,
            preserve_event_navigation: document_options.preserve_event_navigation,
            omit_navigation_references: false,
            legacy_vue2: document_options.legacy_vue2,
            dialect: document_options.dialect,
            template_syntax: TemplateSyntaxMode::default(),
            experimental_in_tag_comments: false,
            experimental_patterned_template: document_options.experimental_patterned_template,
            experimental_strict_slot_children: false,
            hoist_shared_preamble,
            // The generic single-document API remains byte-identical to batch
            // generation. Editor VirtualProject callers opt into local owner
            // aliases through their explicit editor project configuration.
            local_component_ownership_helpers: false,
            inline_auto_import_stubs: false,
            omit_vite_client_reference: false,
            tsx_module: use_tsx_virtual,
            javascript_module: false,
            declaration_key: None,
            runtime_prop_resolve_cache: None,
        },
    )?;
    authored.remap_mappings(&mut mappings);
    if use_tsx_virtual {
        prepend_vue_jsx_reference(
            &mut code,
            &mut mappings,
            &mut semantic_links,
            &mut prop_default_key_links,
        );
    }

    let rewritten = match alias_resolver {
        Some(resolver) => rewriter.rewrite_with_alias_resolver_and_missing_vue_policy(
            &code,
            source_type,
            path.parent(),
            resolver,
            document_options.preserve_missing_vue_diagnostics,
        ),
        None => rewriter.rewrite_with_missing_vue_policy(
            &code,
            source_type,
            path.parent(),
            document_options.preserve_missing_vue_diagnostics,
        ),
    };
    let mut mapping = ProjectionMapping::from_parts(mappings, semantic_links);
    mapping.restore_row_metadata(mapping_meta);
    mapping.set_prop_default_key_links(prop_default_key_links);
    Ok(VueDocumentVirtualTs {
        code: rewritten.code,
        pre_rewrite_code: code,
        mapping,
        import_source_map: rewritten.source_map,
        source_type,
        virtual_suffix: if use_tsx_virtual { ".tsx" } else { ".ts" },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn single_document_generation_retains_configured_template_ref_authority() {
        let source = "<script setup lang=\"ts\">\nconst target = useTemplateRef('target');\n</script>\n<template><button ref=\"target\" /></template>\n";
        let cases: [(bool, &[&str]); 2] = [
            (
                true,
                &[
                    "  type __vizeInferRefIsVue = true;",
                    "  type __vizeInferRefGlobal = $UseTemplateRef;",
                ],
            ),
            (false, &[]),
        ];
        for (configured, expected) in cases {
            let document = generate_vue_document_virtual_ts_with_options(
                Path::new("App.vue"),
                source,
                &VirtualTsOptions::default(),
                &ImportRewriter::new(),
                false,
                VueDocumentVirtualTsOptions {
                    configured_global_template_ref: configured,
                    ..Default::default()
                },
            )
            .unwrap();
            let actual = document
                .pre_rewrite_code
                .lines()
                .filter(|line| line.strip_prefix("  type __vizeInferRef").is_some())
                .collect::<Vec<_>>();
            assert_eq!(actual, expected, "{}", document.pre_rewrite_code);
        }
    }

    #[test]
    fn single_document_with_defaults_preserves_prop_documentation() {
        let source = r#"<script setup lang="ts">
interface Props {
  /** Visible label. */
  label?: string
}
const props = withDefaults(defineProps<Props>(), { label: 'ok' })
</script>"#;
        for hoisted in [false, true] {
            let document = generate_vue_document_virtual_ts_with_options(
                Path::new("Props.vue"),
                source,
                &VirtualTsOptions::default(),
                &ImportRewriter::new(),
                hoisted,
                VueDocumentVirtualTsOptions {
                    preserve_event_navigation: true,
                    ..Default::default()
                },
            )
            .unwrap();
            let code = &document.pre_rewrite_code;
            assert_eq!(
                code.matches(
                    "): __WithDefaultsResult<_T, _D, _BKeys> & { readonly [K in keyof _T]: unknown };"
                )
                .count(),
                1,
                "{code}",
            );
            // Without module-local owner aliases both macros name the same
            // shared `__DefineProps`, so `defineProps` keeps its hoisted alias.
            for (needle, count) in [
                (
                    "const defineProps = __vize_defineProps;",
                    usize::from(hoisted),
                ),
                (
                    "  function defineProps<_T = unknown>(): __DefineProps<",
                    usize::from(!hoisted),
                ),
            ] {
                assert_eq!(code.matches(needle).count(), count, "{needle}\n{code}");
            }
        }
    }
}
