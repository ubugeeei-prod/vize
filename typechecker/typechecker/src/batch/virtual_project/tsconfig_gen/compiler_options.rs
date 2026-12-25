//! The compiler options of the project being checked.
use super::super::VirtualProject;
use crate::batch::error::CorsaResult;
use serde_json::{Map, Value};
use std::path::{Path, PathBuf};
use vize_typechecker_config::compiler_inputs::CompilerInputs;
use vize_typechecker_config::compiler_options::CompilerOptionsContext;

pub(in super::super) use vize_typechecker_config::compiler_options::FlattenedCompilerOptions;
pub use vize_typechecker_config::compiler_options::UnresolvedExtends;

impl VirtualProject {
    #[expect(clippy::disallowed_types, reason = "serde_json keys are std String")]
    pub(in super::super) fn load_compiler_options(
        &self,
        tsconfig_path: Option<&Path>,
    ) -> CorsaResult<Map<std::string::String, Value>> {
        Ok(self.load_compiler_options_flattened(tsconfig_path)?.options)
    }

    /// Flatten the effective options without changing path spellings. The
    /// input-less option probe validates syntax only, so its paths stay inert.
    #[expect(clippy::disallowed_types, reason = "serde_json keys are std String")]
    pub(in super::super) fn load_compiler_options_verbatim(
        &self,
        tsconfig_path: Option<&Path>,
    ) -> CorsaResult<Map<std::string::String, Value>> {
        self.load_compiler_options_verbatim_with_inputs(tsconfig_path, None)
    }

    #[expect(clippy::disallowed_types, reason = "serde_json keys are std String")]
    pub(in super::super) fn load_compiler_options_verbatim_with_inputs(
        &self,
        tsconfig_path: Option<&Path>,
        inputs: Option<&CompilerInputs>,
    ) -> CorsaResult<Map<std::string::String, Value>> {
        let Some(tsconfig_path) = tsconfig_path else {
            return Ok(Map::new());
        };
        if let Some(snapshot) = self.compiler_configuration.as_ref()
            && snapshot.tsconfig_path() == Some(tsconfig_path)
        {
            return Ok(snapshot.verbatim.clone());
        }
        CompilerOptionsContext::new(&self.project_root).load_verbatim(tsconfig_path, inputs)
    }

    /// Flatten the chain and rebase `paths` targets onto the project root from
    /// the anchor TypeScript actually uses: the effective `baseUrl` when one is
    /// declared, the winning `paths` map's declaring directory otherwise.
    pub(in super::super) fn load_compiler_options_flattened(
        &self,
        tsconfig_path: Option<&Path>,
    ) -> CorsaResult<FlattenedCompilerOptions> {
        self.load_compiler_options_flattened_with_inputs(tsconfig_path, None)
    }

    pub(in super::super) fn load_compiler_options_flattened_with_inputs(
        &self,
        tsconfig_path: Option<&Path>,
        inputs: Option<&CompilerInputs>,
    ) -> CorsaResult<FlattenedCompilerOptions> {
        if let Some(snapshot) = self.compiler_configuration.as_ref()
            && tsconfig_path == snapshot.tsconfig_path()
        {
            return Ok(snapshot.flattened.clone());
        }
        CompilerOptionsContext::new(&self.project_root).load_flattened(tsconfig_path, inputs)
    }

    pub(in super::super) fn checked_compiler_config_paths(
        &self,
        tsconfig_path: &Path,
    ) -> CorsaResult<Vec<PathBuf>> {
        Ok(self
            .load_compiler_options_flattened(Some(tsconfig_path))?
            .input_paths)
    }
}
