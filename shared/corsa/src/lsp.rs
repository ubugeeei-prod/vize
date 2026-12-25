//! Diagnostics as the native checker's language server sends them.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use vize_shared_lib::String;

/// What a client says when this platform cannot attach a chosen project file.
pub const EXPLICIT_CONFIG_ATTACHMENT_UNSUPPORTED: &str =
    "Explicit editor configuration attachment is unsupported on this platform";

/// LSP Diagnostic
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LspDiagnostic {
    pub range: LspRange,
    pub severity: Option<i32>,
    pub code: Option<Value>,
    pub source: Option<String>,
    pub message: String,
}

/// LSP Range
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LspRange {
    pub start: LspPosition,
    pub end: LspPosition,
}

/// LSP Position
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LspPosition {
    pub line: u32,
    pub character: u32,
}
