//! Main linter entry point.
//!
//! High-performance Vue template linter with arena allocation.
//! Split into:
//! - [`config`]: `Linter` struct, builder methods, and `LintResult`
//! - [`engine`]: Core linting methods and template extraction

mod category_config;
mod category_rules;
mod compatibility;
mod config;
mod config_rule_options;
#[cfg(not(target_arch = "wasm32"))]
pub(crate) mod corsa_session;
#[cfg(not(target_arch = "wasm32"))]
mod corsa_session_flight;
#[cfg(not(target_arch = "wasm32"))]
mod corsa_session_pool;
pub(crate) mod css_rules;
mod engine;
mod formatter_policy;
mod musea_config;
pub(crate) mod musea_rules;
#[cfg(not(target_arch = "wasm32"))]
pub(crate) mod native_type_aware;
mod pending;
pub(crate) use pending::PendingLintResult;
mod restricted_rules;
mod rule_selection;
pub(crate) mod run_type_sources;
pub(crate) mod script_rules;
mod severity;
pub(crate) mod sfc_scripts;

pub use config::{LintResult, Linter, SharedTypeSources};

/// Whether `rule_name` can report on a plain `.js` or `.ts` module, which
/// [`Linter::lint_script`] lints with the builtin script rules and, when type
/// aware, the plain-module rules only.
pub fn rule_runs_on_plain_scripts(rule_name: &str) -> bool {
    #[cfg(not(target_arch = "wasm32"))]
    if native_type_aware::PLAIN_MODULE_RULES.contains(&rule_name) {
        return true;
    }
    script_rules::builtin_script_rules()
        .iter()
        .any(|rule| rule.name == rule_name)
}
#[cfg(not(target_arch = "wasm32"))]
pub use engine::PreparedLint;
pub(crate) use engine::{MacroTypeResolution, ReadDemand, analyze_descriptor_for_lint};

#[cfg(test)]
#[expect(clippy::string_slice, reason = "tests assert by panicking")]
mod tests;
