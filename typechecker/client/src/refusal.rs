//! Why the native checker did not answer for an original source.

use vize_compiler_emitter::targets::ts::{ProjectionError, vue::VueProjectionError};

use crate::protocol::CorsaBridgeError;

/// Refusals preserve the original File; no legacy checker fallback is attempted.
#[derive(Debug)]
pub enum OriginalProgramError {
    Projection(ProjectionError),
    MissingConfiguredProject,
    InvalidSourcePath,
    OutsideProject,
    SourceKindMismatch,
    UnsupportedModuleGoal,
    UnsupportedConfiguredProject,
    UnconfiguredSource,
    SourceChanged,
    ConfigurationChanged,
    Backend(CorsaBridgeError),
    IncompleteDiagnosticReport,
}

impl std::fmt::Display for OriginalProgramError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "original Program check refused: {self:?}")
    }
}

impl std::error::Error for OriginalProgramError {}

/// A typed refusal keeps the original native SFC untouched.
#[derive(Debug)]
pub enum NativeVueError {
    Projection(VueProjectionError),
    Identity(OriginalProgramError),
    ProjectionCollision,
    UnconfiguredProjection,
    Backend(CorsaBridgeError),
    IncompleteDiagnosticReport,
}
impl std::fmt::Display for NativeVueError {
    fn fmt(&self, out: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(out, "native Vue check refused: {self:?}")
    }
}
impl std::error::Error for NativeVueError {}
