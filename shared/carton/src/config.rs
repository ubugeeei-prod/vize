//! Host discovery and evaluation of Vize configuration.

#[cfg(any(test, feature = "lint-glob"))]
pub mod formatter_lint_plan;
#[expect(
    clippy::disallowed_types,
    reason = "host config evaluation retains its existing std error and process strings"
)]
mod loader;
#[doc(hidden)]
pub use loader::shared_scratch::is_shared_scratch_directory;
#[cfg(any(test, feature = "lint-glob"))]
pub mod matcher;
pub mod plugin_plan;
mod project;
pub use loader::{
    ConfigEvaluationSession, ConfigLoadFailureIdentity, LoadedConfig, LoadedConfigEntryFiles,
    LoadedConfigEntryIgnores, LoadedConfigExperimentalVueFlags, LoadedConfigWithFeatures,
    LoadedFormatterSnapshot, LoadedLibConfig, LoadedLintExecutionConfig, LoadedLspConfig,
    LoadedProjectConfig, PluginLintSidecar, SidecarBudget, SidecarReply,
    enable_config_evaluation_cache, inspect_config_plugins, load_compiler_custom_elements,
    load_compiler_host_compiler, load_compiler_jsx_compat, load_compiler_jsx_mode,
    load_compiler_template_settings, load_compiler_template_syntax, load_compiler_vapor,
    load_compiler_vue_version, load_config,
    load_config_and_linter_plan_with_config_rule_options_and_lint_features_and_source,
    load_config_and_linter_plan_with_lint_features_and_source,
    load_config_and_linter_plan_with_rule_options_and_lint_features_and_source,
    load_config_and_linter_with_features_and_source,
    load_config_and_linter_with_lint_features_and_source, load_config_and_linter_with_source,
    load_config_entry_files_with_source, load_config_entry_ignores_with_source,
    load_config_experimental_vue_flags_with_source, load_config_lint_rule_options,
    load_config_with_features_and_source, load_config_with_formatter_options_and_source,
    load_config_with_source, load_language_server_unstable_flags, load_lib_config_with_source,
    load_linter_config, load_linter_execution_with_source, load_linter_rule_options,
    load_lsp_config_snapshot, load_lsp_config_snapshot_observed, load_project_config_with_source,
    plugin_tools_module, try_discover_formatter_snapshot, try_load_formatter_snapshot,
    try_load_formatter_snapshot_from_serialized, try_load_linter_execution_with_project,
    try_load_linter_execution_with_source, try_load_project_config_from_root,
    try_load_project_config_from_serialized, try_load_project_config_with_source,
    validate_explicit_config_path,
};
pub use project::ProjectModel;
pub use vize_shared_lib::config::*;

#[cfg(any(test, feature = "project-file-policy"))]
pub mod file_policy;
