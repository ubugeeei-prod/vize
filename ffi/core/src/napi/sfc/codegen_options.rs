//! One transport for the public SFC runtime names on every native entry point.

use vize_atelier_core::CodegenOptions;

pub(super) fn sfc_codegen_options(
    source_map: bool,
    runtime_module_name: Option<&str>,
    runtime_global_name: Option<&str>,
) -> CodegenOptions {
    let defaults = CodegenOptions::default();
    CodegenOptions {
        source_map,
        runtime_module_name: runtime_module_name.map_or(defaults.runtime_module_name, Into::into),
        runtime_global_name: runtime_global_name.map_or(defaults.runtime_global_name, Into::into),
        ..defaults
    }
}

/// Enter both scopes on the compiling worker, including parallel batch jobs.
pub(crate) fn with_sfc_options<R>(
    whitespace: crate::whitespace::ResolvedWhitespace,
    indexed_if: Option<bool>,
    compile: impl FnOnce() -> R,
) -> R {
    vize_compiler_vapor::with_indexed_if(indexed_if.unwrap_or(false), || whitespace.apply(compile))
}
