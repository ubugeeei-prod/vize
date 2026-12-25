//! The shared selected-project option loader, with every read observed.
use crate::compiler_inputs::{CompilerInputs, read_jsonc};
use serde_json::{Map, Value};
use std::path::Path;
use vize_carton::typescript_project as shared;
use vize_corsa::error::{CorsaError, CorsaResult};

pub use shared::{FlattenedCompilerOptions, UnresolvedExtends};

/// Preserve Canon input observations and error spelling while sharing parsing.
pub struct CanonConfigHost<'a> {
    pub inputs: Option<&'a CompilerInputs>,
}
impl shared::CompilerConfigHost for CanonConfigHost<'_> {
    type Error = CorsaError;
    fn read_jsonc(&self, path: &Path) -> CorsaResult<Value> {
        read_jsonc(path, self.inputs)
    }
    fn read_jsonc_observed(&self, path: &Path) -> CorsaResult<Value> {
        // CompilerInputs already binds the observed identity to consumed bytes.
        // Reusing it avoids a second ancestor-link scan for every config read.
        read_jsonc(path, self.inputs)
    }
    fn read_extends_package(&self, path: &Path) -> Option<shared::ConfigPackage> {
        // Reuse the captured bytes, so condition priority and validation
        // describe the same manifest even if it changes during a load.
        match self.inputs {
            Some(inputs) => shared::ConfigPackage::parse(
                &inputs
                    .read_content(&shared::normalize_path_lexically(path))
                    .ok()?,
            )
            .ok(),
            None => shared::ConfigPackage::read(path),
        }
    }
    fn configuration_error(&self, message: vize_carton::String) -> CorsaError {
        CorsaError::Configuration(message)
    }
    fn observe(&self, path: &Path) {
        if let Some(inputs) = self.inputs {
            inputs.observe(path);
        }
    }
    fn resolve_extends(&self, path: &Path, specifier: &str) -> Option<std::path::PathBuf> {
        if let Some(inputs) = self.inputs {
            return inputs.resolve("extends", path, specifier, || {
                shared::resolve_extended_tsconfig_path(path, specifier, self)
            });
        }
        shared::resolve_extended_tsconfig_path(path, specifier, self)
    }
}

/// The Canon facade retains selected-root and strict-admission policy.
pub struct CompilerOptionsContext<'a> {
    inner: shared::CompilerOptionsContext<'a>,
}
impl<'a> CompilerOptionsContext<'a> {
    pub fn new(root: &'a Path) -> Self {
        Self {
            inner: shared::CompilerOptionsContext::new(root),
        }
    }
    pub fn observed(root: &'a Path) -> Self {
        Self {
            inner: shared::CompilerOptionsContext::observed(root),
        }
    }
    #[expect(clippy::disallowed_types, reason = "serde_json keys are std String")]
    pub fn load_verbatim(
        &self,
        config: &Path,
        inputs: Option<&CompilerInputs>,
    ) -> CorsaResult<Map<std::string::String, Value>> {
        self.inner
            .load_verbatim(config, &CanonConfigHost { inputs })
    }
    pub fn load_flattened(
        &self,
        config: Option<&Path>,
        inputs: Option<&CompilerInputs>,
    ) -> CorsaResult<FlattenedCompilerOptions> {
        self.inner
            .load_flattened(config, &CanonConfigHost { inputs })
    }
}

/// Read the `extends` chain of one project config: the first error, or the
/// entries TypeScript reports (TS6053) and skips.
pub fn unresolved_extends(
    project_root: &Path,
    tsconfig: &Path,
) -> CorsaResult<Vec<UnresolvedExtends>> {
    let project_root = vize_carton::path::canonicalize_non_verbatim(project_root);
    let tsconfig = vize_carton::path::normalize_windows_verbatim_path(tsconfig.to_path_buf());
    CompilerOptionsContext::new(&project_root)
        .load_flattened(Some(&tsconfig), None)
        .map(|flattened| flattened.unresolved_extends)
}
