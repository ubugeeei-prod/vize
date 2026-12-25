//! Shared types for bindings.
//!
//! These types are FFI boundary types used by both NAPI and WASM builds,
//! so they use `std::string::String` for JavaScript interop compatibility.

#![expect(
    clippy::disallowed_types,
    reason = "binding option types are serde structs shared by N-API and wasm-bindgen"
)]

use serde::{Deserialize, Serialize};

#[cfg(feature = "napi")]
use napi_derive::napi;

/// Compiler options for bindings
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[cfg_attr(feature = "napi", napi(object))]
#[serde(rename_all = "camelCase")]
pub struct CompilerOptions {
    /// Vue template whitespace strategy, or Vize's opt-in Vue 2 migration modes ("vue2-line-breaks", "vue2-preserve").
    #[serde(default)]
    pub whitespace: Option<String>,
    /// Output mode: "module" or "function"
    #[serde(default)]
    pub mode: Option<String>,
    /// Whether to prefix identifiers
    #[serde(default)]
    pub prefix_identifiers: Option<bool>,
    /// Whether to hoist static nodes
    #[serde(default)]
    pub hoist_static: Option<bool>,
    /// Whether to cache event handlers
    #[serde(default)]
    pub cache_handlers: Option<bool>,
    /// Scope ID for scoped CSS
    #[serde(default)]
    pub scope_id: Option<String>,
    /// Whether in SSR mode
    #[serde(default)]
    pub ssr: Option<bool>,
    /// Whether to generate source map
    #[serde(default)]
    pub source_map: Option<bool>,
    /// Filename for source map
    #[serde(default)]
    pub filename: Option<String>,
    /// Current component name for direct template compilation.
    #[serde(default)]
    pub component_name: Option<String>,
    /// Output mode: "vdom" or "vapor"
    #[serde(default)]
    pub output_mode: Option<String>,
    /// Whether the template contains TypeScript
    #[serde(default)]
    pub is_ts: Option<bool>,
    /// Whether the template targets a custom renderer instead of the DOM.
    #[serde(default)]
    pub custom_renderer: Option<bool>,
    /// Tag patterns that compile as custom elements instead of Vue components.
    #[serde(default)]
    pub custom_elements: Option<Vec<String>>,
    /// Template syntax compatibility mode: "standard", "strict", or "quirks".
    #[serde(default)]
    pub template_syntax: Option<String>,
    /// Enable experimental Vue in-tag comments (`// ...`) inside opening tags.
    #[serde(default)]
    pub experimental_in_tag_comments: Option<bool>,
    /// Enable experimental `v-match` / `v-when` patterned template desugaring.
    #[serde(default)]
    pub experimental_patterned_template: Option<bool>,
    /// Enable experimental reserved `<Self>` component references.
    #[serde(default)]
    pub experimental_self_component: Option<bool>,
    /// Accepted for option-shape parity; strict slot child checks run through
    /// SFC/check surfaces rather than direct template compilation.
    #[serde(default)]
    pub experimental_strict_slot_children: Option<bool>,
    /// Enable experimental server-script related RFC surface.
    #[serde(default)]
    pub experimental_server_script: Option<bool>,
    /// Module name for runtime imports.
    #[serde(default)]
    pub runtime_module_name: Option<String>,
    /// Global variable name for standalone/function mode.
    #[serde(default)]
    pub runtime_global_name: Option<String>,
    /// Script extension handling: "preserve" (keep TypeScript) or "downcompile" (transpile to JS)
    /// Defaults to "downcompile"
    #[serde(default)]
    pub script_ext: Option<String>,
}

/// Normalize FFI custom-element tag patterns into compiler-owned strings.
///
/// Only the NAPI and WASM bridges consume this, so it is gated to those builds
/// to keep default-feature builds free of dead code.
#[cfg(any(feature = "napi", feature = "wasm"))]
pub(crate) fn custom_element_patterns(patterns: Option<&[String]>) -> Vec<vize_shared_lib::String> {
    patterns
        .unwrap_or_default()
        .iter()
        .map(|pattern| pattern.as_str().into())
        .collect()
}

/// Compile result
#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "napi", napi(object))]
#[serde(rename_all = "camelCase")]
pub struct CompileResult {
    /// Generated code
    pub code: String,
    /// Preamble code (imports)
    pub preamble: String,
    /// AST (serialized as JSON)
    pub ast: serde_json::Value,
    /// Source map
    #[serde(skip_serializing_if = "Option::is_none")]
    pub map: Option<serde_json::Value>,
    /// Used helpers
    pub helpers: Vec<String>,
    /// Template strings for Vapor mode static parts
    #[serde(skip_serializing_if = "Option::is_none")]
    pub templates: Option<Vec<String>>,
    /// Recoverable compiler warnings (Vapor mode)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub warnings: Option<Vec<String>>,
}

/// Compile error
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompileError {
    /// Error code
    pub code: String,
    /// Error message
    pub message: String,
    /// Source location
    #[serde(skip_serializing_if = "Option::is_none")]
    pub loc: Option<SourceLocation>,
}

/// Source location for errors
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SourceLocation {
    pub start: Position,
    pub end: Position,
    pub source: String,
}

/// Position in source
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Position {
    pub offset: u32,
    pub line: u32,
    pub column: u32,
}
