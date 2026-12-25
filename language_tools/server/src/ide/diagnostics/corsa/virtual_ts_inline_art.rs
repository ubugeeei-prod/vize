//! Virtual TypeScript generation for inline `<art>` blocks in Vue SFCs.

use tower_lsp::lsp_types::Url;
use vize_shared_lib::cstr;
use vize_typechecker::virtual_ts::{
    VirtualTsOptions, generate_virtual_ts_with_offsets,
    generate_virtual_ts_with_offsets_legacy_vue2, generate_virtual_ts_with_offsets_options_api,
};

use super::super::{DiagnosticService, VirtualTsResult};

fn add_inline_host_component_binding(
    options: &mut VirtualTsOptions,
    summary: &vize_semantic::Croquis,
    path: &str,
) {
    let Some(stem) = std::path::Path::new(path)
        .file_stem()
        .and_then(|value| value.to_str())
    else {
        return;
    };
    let component_name = vize_semantic::naming::to_pascal_case(stem);
    if vize_semantic::facts::component_usage_list(summary)
        .iter()
        .any(|usage| usage.name.as_str() == component_name.as_str())
    {
        options.auto_import_stubs.push(cstr!(
            "declare const {component_name}: {{ new (): {{ $props: Props }} }};"
        ));
        options
            .external_template_bindings
            .push(component_name.clone());
    }
}

impl DiagnosticService {
    /// `descriptor` is the resident parse of `content`. Offsets in it address
    /// that buffer; a rejected SFC yields no inline art document.
    pub(in crate::ide::diagnostics) fn generate_virtual_ts_for_inline_art_variants(
        uri: &Url,
        content: &str,
        descriptor: &vize_compiler_sfc::SfcDescriptor<'_>,
        options_api: bool,
        legacy_vue2: bool,
        base_options: &VirtualTsOptions,
    ) -> Vec<(usize, VirtualTsResult)> {
        if uri.path().ends_with(".art.vue") || !content.contains("<art") {
            return Vec::new();
        }

        let mut results = Vec::new();
        let mut variant_index = 0usize;

        for custom in &descriptor.custom_blocks {
            if custom.block_type != "art" {
                continue;
            }

            let variants =
                crate::virtual_code::inline_art_variants(custom.content.as_ref(), custom.loc.start);
            if variants.is_empty() {
                continue;
            }

            for variant in variants {
                let current_variant_index = variant_index;
                variant_index += 1;

                let Some(template_content) =
                    content.get(variant.template_start..variant.template_end)
                else {
                    continue;
                };
                if template_content.trim().is_empty() {
                    continue;
                }

                let template_allocator = vize_shared_lib::Allocator::new();
                let (template_ast, _) = vize_parser::parse(&template_allocator, template_content);
                let analysis = vize_compiler_sfc::croquis::analyze_sfc_descriptor_resolved(
                    descriptor,
                    Some(&template_ast),
                    vize_compiler_sfc::croquis::SfcCroquisOptions::full(),
                    options_api,
                    legacy_vue2,
                    uri.path(),
                );

                let script_content = analysis.script_content.unwrap_or_default();
                let script_offset = analysis.script_offset;
                let mut virtual_ts_options = base_options.clone();
                add_inline_host_component_binding(
                    &mut virtual_ts_options,
                    &analysis.croquis,
                    uri.path(),
                );

                let generate_virtual_ts = if legacy_vue2 {
                    generate_virtual_ts_with_offsets_legacy_vue2
                } else if options_api {
                    generate_virtual_ts_with_offsets_options_api
                } else {
                    generate_virtual_ts_with_offsets
                };
                let output = generate_virtual_ts(
                    &analysis.croquis,
                    Some(script_content.as_str()),
                    Some(&template_ast),
                    script_offset,
                    variant.template_start as u32,
                    &virtual_ts_options,
                );
                let code = output.code;

                results.push((
                    current_variant_index,
                    VirtualTsResult::from_projection(code, output.mapping, Default::default()),
                ));
            }
        }

        results
    }
}
