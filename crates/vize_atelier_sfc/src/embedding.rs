//! Compile SFC sources for hosts that execute the emitted module directly.
//!
//! The bundler plugins perform a small amount of module assembly after the
//! compiler runs: they bind inline default exports to `_sfc_main`, attach
//! scoped-style metadata, and wrap template-only render exports. Rust hosts that
//! do not use a JavaScript bundler need the same output contract, so this
//! module exposes it as one parse-compile-assemble pipeline.

use crate::component_output::{
    SfcComponentAssemblyError, assemble_sfc_component_output_with_shape,
};
use crate::module_shape::finalize_module_output_with_map;
use crate::types::{BindingMetadata, SfcCompileOptions, SfcDescriptor, SfcError, SfcMacroArtifact};
use crate::{compile_sfc, generate_bundler_scope_id};
use vize_carton::{String, ToCompactString};

/// JavaScript/CSS produced for direct execution by an embedding host.
///
/// `code` is JavaScript whenever the input language can be lowered by the
/// compiler. JSX/TSX script blocks intentionally remain JSX for the host to
/// lower with [`crate::transform_tsx_to_automatic_js`] or another transformer,
/// because the automatic-runtime import source is application-specific.
#[derive(Debug, Clone)]
pub struct EmbeddedSfcCompileResult {
    /// Executable component module. It has a default component export whenever
    /// `exports_component` is true.
    pub code: String,
    /// Compiled CSS from all style blocks.
    pub css: Option<String>,
    /// Source map after any TypeScript stripping needed for JavaScript output.
    ///
    /// Component-module assembly is applied after compiler source-map generation
    /// and is not yet reflected in this map. Hosts that need exact final-module
    /// mappings should compose the lower-level assembly API with their own map
    /// editing, as the JavaScript builders do with MagicString.
    pub map: Option<serde_json::Value>,
    /// Compile errors recoverable enough to report with partial output.
    pub errors: Vec<SfcError>,
    /// Compile warnings.
    pub warnings: Vec<SfcError>,
    /// Script binding metadata.
    pub bindings: Option<BindingMetadata>,
    /// Compile-time macro artifacts extracted from script blocks.
    pub macro_artifacts: Vec<SfcMacroArtifact>,
    /// Files consulted besides the SFC.
    pub dependencies: Vec<String>,
    /// Whether any style block is scoped.
    pub has_scoped_style: bool,
    /// Raw scope id used in the emitted template and CSS, without `data-v-`.
    pub scope_id: Option<String>,
    /// Whether the assembler could normalize the module to a default component
    /// export. It is false only for unusual user code whose own `_sfc_main`
    /// binding prevents safe rewriting; the unmodified compiler output is then
    /// still returned in `code`.
    pub exports_component: bool,
}

/// Compile one parsed `.vue` descriptor into a directly executable component
/// module.
///
/// This is the Rust-host equivalent of the compile-plus-output-assembly path in
/// the JavaScript plugins, minus bundler-specific concerns such as style module
/// imports, HMR, custom blocks, and asset URL rewriting. Taking the descriptor
/// lets the host inspect or reject blocks before compilation without parsing
/// the source twice.
///
/// When a scoped style is present and no explicit `options.scope_id` is
/// supplied, the id is generated with [`generate_bundler_scope_id`]. Passing an
/// explicit id remains the way to align embedded output with an existing file
/// or module identity scheme.
pub fn compile_sfc_for_embedding(
    descriptor: &SfcDescriptor<'_>,
    mut options: SfcCompileOptions,
) -> Result<EmbeddedSfcCompileResult, SfcError> {
    let source = descriptor.source.as_ref();
    let has_scoped_style = descriptor.styles.iter().any(|style| style.scoped);

    // A host commonly parses with one `SfcParseOptions` value and then passes
    // default compile options. The descriptor is the authority in that case:
    // without this, every such component would be compiled as `anonymous.vue`
    // and scoped styles would share one generated scope id.
    if options.parse.filename.is_empty() && !descriptor.filename.is_empty() {
        options.parse.filename = descriptor.filename.as_ref().into();
    }

    if has_scoped_style && options.scope_id.is_none() {
        let fallback_filename = options.script.id.as_deref().unwrap_or("anonymous.vue");
        let filename = if options.parse.filename.is_empty() {
            fallback_filename
        } else {
            options.parse.filename.as_str()
        };
        options.scope_id = Some(generate_bundler_scope_id(
            filename,
            None,
            options.template.is_prod,
            Some(source),
        ));
    }
    let scope_id = has_scoped_style.then(|| options.scope_id.clone()).flatten();

    let result = compile_sfc(descriptor, options)?;
    let (code, shape, map) = finalize_module_output_with_map(result.code, false, result.map);
    let Some(shape) = shape else {
        return Err(assembly_error(SfcComponentAssemblyError::UnparseableModule));
    };
    let assembly = assemble_sfc_component_output_with_shape(&code, &shape, scope_id.as_deref())
        .map_err(assembly_error)?;

    Ok(EmbeddedSfcCompileResult {
        code: assembly.code,
        css: result.css,
        map,
        errors: result.errors,
        warnings: result.warnings,
        bindings: result.bindings,
        macro_artifacts: result.macro_artifacts,
        dependencies: result.dependencies,
        has_scoped_style,
        scope_id,
        exports_component: assembly.exports_component,
    })
}

fn assembly_error(error: SfcComponentAssemblyError) -> SfcError {
    SfcError {
        message: error.to_compact_string(),
        code: Some("SFC_MODULE_ASSEMBLY".into()),
        loc: None,
    }
}

#[cfg(test)]
mod tests;
