//! Declaration emit wiring for `vize build --declaration`.
//!
//! The built SFC sources become the inputs of a check run that writes its
//! declarations to the build output directory, so `vize build --declaration`
//! emits exactly what `vize check --declaration` would emit for the same files.
//! The caller supplies that run: this crate compiles without a type checker.

use std::path::PathBuf;

use super::output::PlannedInput;
use crate::{BuildArgs, DeclarationRequest};

/// The declaration run for the built SFC sources.
#[expect(clippy::disallowed_types, reason = "dependency API uses std String")]
pub(super) fn request(args: &BuildArgs, inputs: &[PlannedInput]) -> DeclarationRequest {
    DeclarationRequest {
        patterns: inputs
            .iter()
            .map(|input| input.source.to_string_lossy().into_owned())
            .collect::<Vec<std::string::String>>(),
        config: args.config.clone(),
        no_config: args.no_config,
        verbose: args.verbose,
        declaration_dir: declaration_output_dir(args),
    }
}

/// Absolute directory declarations are written to: `--declaration-dir` when
/// given, otherwise the build output directory. Resolved against the current
/// directory because both build flags are documented as cwd-relative, while
/// the check runner resolves relative declaration dirs against the project
/// root.
fn declaration_output_dir(args: &BuildArgs) -> PathBuf {
    let dir = args.declaration_dir.as_deref().unwrap_or(&args.output);
    if dir.is_absolute() {
        return dir.to_path_buf();
    }
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    vize_carton::path::canonicalize_non_verbatim(&cwd.join(dir))
}
