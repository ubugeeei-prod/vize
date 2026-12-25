//! Config paths and JSONC; the custody of config inputs stays with CompilerInputs.
use crate::{compiler_inputs::CompilerInputs, compiler_options::CanonConfigHost};
use serde_json::Value;
pub use shared::normalize_path_lexically;
use std::path::{Path, PathBuf};
use vize_carton::typescript_project::{self as shared, CompilerConfigHost};
use vize_corsa::error::CorsaResult;

pub fn resolve_extended_tsconfig_path(path: &Path, extends: &str) -> Option<PathBuf> {
    resolve_extended_tsconfig_path_with_inputs(path, extends, None)
}
pub fn resolve_extended_tsconfig_path_with_inputs(
    path: &Path,
    extends: &str,
    inputs: Option<&CompilerInputs>,
) -> Option<PathBuf> {
    CanonConfigHost { inputs }.resolve_extends(path, extends)
}
pub fn resolve_extended_tsconfig_path_with_dependencies(
    path: &Path,
    extends: &str,
    dependencies: &mut Vec<PathBuf>,
) -> Option<PathBuf> {
    shared::resolve_extended_tsconfig_path_with_dependencies(
        path,
        extends,
        &CanonConfigHost { inputs: None },
        dependencies,
    )
}
pub fn parse_jsonc_value(content: &str) -> CorsaResult<Value> {
    Ok(shared::parse_jsonc_value(content)?)
}

pub fn is_declaration_file(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .is_some_and(is_declaration_file_name)
}

pub fn is_declaration_file_name(name: &str) -> bool {
    name.ends_with(".d.ts") || name.ends_with(".d.mts") || name.ends_with(".d.cts")
}

#[cfg(test)]
mod bom_tests;
