//! Public entry points for virtual TypeScript generation: thin wrappers that
//! fix offsets and generation flags before delegating to
//! [`super::generate_virtual_ts_with_shared_parses`].

use vize_croquis::Croquis;

use crate::virtual_ts::generic_parameters::GenericParameters;
use crate::virtual_ts::types::{VirtualTsGenerationOptions, VirtualTsOptions, VirtualTsOutput};

use super::generate_virtual_ts_with_shared_parses;
#[cfg(feature = "original-import-products")]
pub use super::imports::{OriginalImportError, OriginalImportFacts};

/// [`generate_virtual_ts_with_shared_parses`] with every script read parsed
/// privately, for callers outside a projection that shares its parses.
pub(crate) fn generate_virtual_ts_with_offsets_and_checks(
    summary: &Croquis,
    script_content: Option<&str>,
    template_ast: Option<&vize_relief::RootNode<'_>>,
    script_offset: u32,
    template_offset: u32,
    options: &VirtualTsOptions,
    generation_options: VirtualTsGenerationOptions<'_>,
) -> VirtualTsOutput {
    generate_virtual_ts_with_shared_parses(
        summary,
        script_content,
        template_ast,
        script_offset,
        template_offset,
        options,
        (generation_options, None),
    )
}

/// Generate virtual TypeScript from Vue SFC analysis.
///
/// This ensures compiler macros like defineProps are ONLY valid in setup scope.
pub fn generate_virtual_ts(
    summary: &Croquis,
    script_content: Option<&str>,
    template_ast: Option<&vize_relief::RootNode<'_>>,
    template_offset: u32,
) -> VirtualTsOutput {
    generate_virtual_ts_with_offsets(
        summary,
        script_content,
        template_ast,
        0,
        template_offset,
        &VirtualTsOptions::default(),
    )
}

/// Generate virtual TypeScript with explicit script and template offsets.
///
/// `script_offset` is the byte offset of the script content within the SFC file.
/// `template_offset` is the byte offset of the template content within the SFC file.
/// When these are provided, source mappings point to SFC-absolute positions.
/// `options` controls template globals and other generation settings.
pub fn generate_virtual_ts_with_offsets(
    summary: &Croquis,
    script_content: Option<&str>,
    template_ast: Option<&vize_relief::RootNode<'_>>,
    script_offset: u32,
    template_offset: u32,
    options: &VirtualTsOptions,
) -> VirtualTsOutput {
    generate_virtual_ts_with_offsets_and_checks(
        summary,
        script_content,
        template_ast,
        script_offset,
        template_offset,
        options,
        VirtualTsGenerationOptions::default(),
    )
}

/// Generate the complete ordinary Canon document while original L2 import
/// declarations replace its compatibility import-slice parses. The facts must
/// belong to this exact script buffer and every selected import statement.
/// This explicit entry does not choose a production backend or admit a File.
#[cfg(feature = "original-import-products")]
#[inline]
pub fn generate_virtual_ts_with_original_imports(
    summary: &Croquis,
    script_content: &str,
    template_ast: Option<&vize_relief::RootNode<'_>>,
    script_offset: u32,
    template_offset: u32,
    options: &VirtualTsOptions,
    original: &OriginalImportFacts<'_>,
) -> Result<VirtualTsOutput, OriginalImportError> {
    original.validate(summary, Some(script_content))?;
    Ok(generate_virtual_ts_with_offsets_and_checks(
        summary,
        Some(script_content),
        template_ast,
        script_offset,
        template_offset,
        options,
        VirtualTsGenerationOptions {
            original_imports: (!summary.import_statements.is_empty()
                || original.whitespace_source().is_some())
            .then_some(original),
            ..Default::default()
        },
    ))
}

/// Generate virtual TypeScript for a Croquis analyzed on merged script text.
///
/// `split_script_setup_offsets` is `(synthetic_setup_start, source_setup_start)`
/// from the descriptor analysis. Spans at or after the synthetic start map
/// through the authored `<script setup>` block. `None` keeps every span
/// relative to `script_offset`.
pub fn generate_virtual_ts_with_split_offsets(
    summary: &Croquis,
    script_content: Option<&str>,
    template_ast: Option<&vize_relief::RootNode<'_>>,
    script_offset: u32,
    template_offset: u32,
    options: &VirtualTsOptions,
    split_script_setup_offsets: Option<(usize, usize)>,
) -> VirtualTsOutput {
    generate_virtual_ts_with_offsets_and_checks(
        summary,
        script_content,
        template_ast,
        script_offset,
        template_offset,
        options,
        VirtualTsGenerationOptions {
            split_script_setup_offsets,
            ..Default::default()
        },
    )
}

/// [`generate_virtual_ts_with_split_offsets`] with the descriptor's anchored
/// `<script setup generic>` plan, so the setup signature maps onto the attribute.
#[expect(
    clippy::too_many_arguments,
    reason = "the split entry plus the anchored plan"
)]
pub fn generate_virtual_ts_with_generic(
    summary: &Croquis,
    script_content: Option<&str>,
    template_ast: Option<&vize_relief::RootNode<'_>>,
    script_offset: u32,
    template_offset: u32,
    options: &VirtualTsOptions,
    split_script_setup_offsets: Option<(usize, usize)>,
    generic: Option<&GenericParameters>,
) -> VirtualTsOutput {
    generate_virtual_ts_with_offsets_and_checks(
        summary,
        script_content,
        template_ast,
        script_offset,
        template_offset,
        options,
        VirtualTsGenerationOptions {
            split_script_setup_offsets,
            generic_parameters: generic,
            ..Default::default()
        },
    )
}

/// Generate virtual TypeScript with Vue 3 Options API binding resolution
/// enabled (opt-in, standard build — no `legacy` feature required).
pub fn generate_virtual_ts_with_offsets_options_api(
    summary: &Croquis,
    script_content: Option<&str>,
    template_ast: Option<&vize_relief::RootNode<'_>>,
    script_offset: u32,
    template_offset: u32,
    options: &VirtualTsOptions,
) -> VirtualTsOutput {
    generate_virtual_ts_with_offsets_and_checks(
        summary,
        script_content,
        template_ast,
        script_offset,
        template_offset,
        options,
        VirtualTsGenerationOptions {
            options_api: true,
            preserve_authored_component: true,
            ..Default::default()
        },
    )
}

#[cfg(feature = "plain-script-bridges")]
pub use super::script_module::{PlainScriptBridge, PlainScriptBridgeError, PlainScriptExportText};
