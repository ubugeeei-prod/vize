#![deny(missing_docs)]

//! # vize_linter
//!
//! Patina - The quality checker for Vize.
//! Linter for Vue.js Single File Components.
//!
//! ## Name Origin
//!
//! **Patina** (/ˈpætɪnə/) refers to the greenish layer that forms on copper,
//! bronze, and similar metals through oxidation over time. In art and antiques,
//! patina is highly valued as it indicates authenticity, age, and quality.
//! `vize_linter` examines Vue SFC code to ensure its quality and authenticity.
//!
//! ## Features
//!
//! - Rich diagnostic output with code snippets and suggestions (like oxlint)
//! - eslint-plugin-vue compatible rules
//! - LSP-ready design for integration with vize_language_server
//!
//! ## Usage
//!
//! ```rust
//! use vize_linter::{Linter, OutputFormat, format_results};
//!
//! let linter = Linter::new();
//! let filename = "test.vue";
//! let source = r#"<div v-for="item in items">{{ item }}</div>"#;
//! let result = linter.lint_template(source, filename);
//!
//! assert!(result.has_errors());
//! let output = format_results(
//!     &[result],
//!     &[(filename.into(), source.into())],
//!     OutputFormat::Plain,
//! );
//! assert!(output.contains("vue/require-v-for-key"));
//!
//! let valid = r#"<div v-for="item in items" :key="item.id">{{ item }}</div>"#;
//! assert!(!linter.lint_template(valid, filename).has_errors());
//! ```
//!
//! ## Rules
//!
//! Currently implemented rules (eslint-plugin-vue compatible):
//!
//! ### Essential Rules
//! - `vue/require-v-for-key` - Require `v-bind:key` with `v-for` directives
//! - `vue/valid-v-for` - Enforce valid `v-for` directives
//! - `vue/valid-v-if` - Enforce valid `v-if` directives
//! - `vue/valid-v-else` - Enforce valid `v-else` directives
//! - `vue/valid-v-bind` - Enforce valid `v-bind` directives
//! - `vue/valid-v-on` - Enforce valid `v-on` directives
//! - `vue/valid-v-model` - Enforce valid `v-model` directives
//! - `vue/valid-v-show` - Enforce valid `v-show` directives
//! - `vue/no-use-v-if-with-v-for` - Disallow using `v-if` on the same element as `v-for`
//! - `vue/no-unused-vars` - Disallow unused variable definitions in `v-for` directives
//! - `vue/no-duplicate-attributes` - Disallow duplicate attributes
//! - `vue/no-template-key` - Disallow key attribute on `<template>`
//! - `vue/no-textarea-mustache` - Disallow mustache interpolation in `<textarea>`
//! - `vue/no-dupe-v-else-if` - Disallow duplicate conditions in v-if chains
//! - `vue/no-reserved-component-names` - Disallow reserved component names
//!
//! ### Strongly Recommended Rules
//! - `vue/no-template-shadow` - Disallow variable shadowing in v-for
//! - `vue/no-multi-spaces` - Disallow multiple consecutive spaces
//! - `vue/v-bind-style` - Enforce v-bind directive style (shorthand or longform)
//! - `vue/v-on-style` - Enforce v-on directive style (shorthand or longform)
//!
//! ### Vapor Migration Rules (based on Vue 3.6.0-beta.1)
//!
//! Template rules:
//! - `vapor/no-vue-lifecycle-events` - Disallow @vue:xxx per-element lifecycle events
//! - `vapor/prefer-static-class` - Prefer static class over dynamic binding
//! - `vapor/no-inline-template` - Disallow deprecated inline-template
//!
//! Script rules enabled by the opinionated preset:
//! - `script/no-options-api` - Disallow Options API patterns (Vapor is Composition-only)
//! - `script/no-get-current-instance` - Disallow getCurrentInstance() (returns null in Vapor)
//!
//! Additional script rules remain manual opt-in:
//! - `script/no-next-tick` - Disallow nextTick() scheduling in Vapor-oriented code
//!
//! ### Musea Rules (for *.art.vue files)
//! - `musea/require-title` - Require a title via `<art>` metadata or `defineArt`
//! - `musea/require-component` - Require a target component via `<art>` metadata or `defineArt`
//! - `musea/valid-variant` - Require name attribute in `<variant>` blocks
//! - `musea/no-empty-variant` - Disallow empty variant blocks
//! - `musea/unique-variant-names` - Require unique variant names
//! - `musea/prefer-design-tokens` - Prefer design token CSS variables over hardcoded primitive values
//!
//! ### Script Rules (manual opt-in, default off unless a built-in preset enables them)
//! - `script/prefer-import-from-vue` - Prefer importing from 'vue' instead of internal packages
//! - `script/no-internal-imports` - Disallow importing from Vue internal modules

#![cfg_attr(
    test,
    expect(
        clippy::disallowed_macros,
        clippy::disallowed_methods,
        clippy::disallowed_types,
        clippy::items_after_test_module,
        clippy::useless_asref,
        reason = "unit tests build fixtures with std strings and format!"
    )
)]

#[macro_use]
extern crate vize_linter_rule;

mod linter;
pub mod markup;
#[cfg(any(test, feature = "legacy-differential"))]
#[doc(hidden)]
pub mod markup_differential;
pub mod output;
pub mod plugin_batch;
mod preset;
mod registry;
pub mod rule_contracts;
#[cfg(test)]
mod rule_tests;
pub mod style;
pub mod telegraph;
#[doc(hidden)]
pub mod visitor;

/// CSS AST provider used by [`ParsedStyleSheet`] and [`rules::css::CssRule`].
pub use lightningcss as css_ast;
#[cfg(not(target_arch = "wasm32"))]
pub use linter::PreparedLint;
pub use linter::css_rules::{BuiltinCssRuleMeta, builtin_css_rules};
pub use linter::script_rules::{BuiltinScriptRuleMeta, builtin_script_rules};
pub use linter::{LintResult, Linter, SharedTypeSources, rule_runs_on_plain_scripts};
pub use markup::{
    L2Markup, LintL2Template, MarkupAttribute, MarkupBinding, MarkupBindingKind, MarkupConditional,
    MarkupContext, MarkupDirective, MarkupDocument, MarkupDocumentVisitor, MarkupElement,
    MarkupElementKind, MarkupList, MarkupNode, MarkupRule, MarkupText,
};
/// The rules that ship with the linter.
pub use vize_linter_builtin_rules as rules;
pub use vize_linter_rule::context::{LintContext, ProjectLintDirectives};
pub use vize_linter_rule::diagnostic::{
    Fix, HelpLevel, HelpRenderTarget, LintDiagnostic, LintSummary, Severity, TextEdit, render_help,
};
pub use vize_linter_rule::ir::{
    ByteRange, LintDocument, LintDocumentKind, ScriptBlock, ScriptLanguage, TemplateBlock,
};
/// Compatibility name retained for one minor release; use [`LintL2Template`].
#[deprecated(note = "use LintL2Template; retained for one minor release (#13707)")]
pub type L2Template<'a> = markup::LintL2Template<'a>;
pub use output::{
    OutputFormat, format_results, format_summary, register_plugin_rule_docs, rule_docs_path,
    use_public_rule_docs,
};
pub use preset::LintPreset;
pub use registry::RuleRegistry;
pub use rules::musea::builtin_musea_rules;
pub use rules::opinionated::vue::{NUXT_BUILTIN_COMPONENTS, VUE_ROUTER_COMPONENTS};
pub use style::{ParsedStyleSheet, StyleDocument, StyleSyntax};
pub use telegraph::{
    Emitter, FormatEmitter, JsonEmitter, LintTransmission, LspDiagnostic, LspEmitter, Telegraph,
    TextEmitter,
};
pub use vize_compiler_jsx::JsxLang;
pub use vize_i18n::Locale;
pub use vize_linter_rule::rule::{Rule, RuleCategory, RuleHooks, RuleMeta};
pub use vize_linter_rule::{html_content_model, ir, native};

/// Lint a Vue template source with default rules
///
/// This is a convenience function for simple use cases.
/// For more control, use `Linter::new()` directly.
pub fn lint(source: &str, filename: &str) -> LintResult {
    Linter::new().lint_template(source, filename)
}

/// Lint JSX/TSX source with default rules.
///
/// Runs markup rules over the shared L2 projection. Refused roots and rules
/// without a markup entry use the explicit Relief fallback. See
/// [`Linter::lint_jsx`].
pub fn lint_jsx(source: &str, filename: &str, lang: JsxLang) -> LintResult {
    Linter::new().lint_jsx(source, filename, lang)
}

/// Lint plain JavaScript/TypeScript source with default script rules.
pub fn lint_script(source: &str, filename: &str) -> LintResult {
    Linter::new().lint_script(source, filename)
}

#[cfg(test)]
mod tests {
    use super::lint;

    #[test]
    fn test_lint_function() {
        let result = lint("<div v-for=\"item in items\"></div>", "test.vue");
        // Should have error for missing :key
        assert!(result.has_errors());
    }

    #[test]
    fn test_lint_valid_template() {
        let result = lint(
            "<div v-for=\"item in items\" :key=\"item.id\">{{ item }}</div>",
            "test.vue",
        );
        assert!(!result.has_errors());
    }
}

#[cfg(feature = "verified-prefer-const")]
pub mod checked_prefer_const;
