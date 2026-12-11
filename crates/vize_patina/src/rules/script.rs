//! Script-level lint rules for Vue.js SFC files. They check TypeScript/JavaScript
//! in `<script>` and `<script setup>` blocks and are **opt-in** via `[rules.script]`.

pub(crate) mod after_await;
#[cfg(feature = "authored-script-rules")]
mod authored;
#[cfg(feature = "authored-script-rules")]
pub use authored::{AuthoredScriptRules, ScriptLintRefusal};
pub(crate) mod component_bindings;
mod component_options;
mod component_options_name_casing;
pub(crate) mod composition_api;
mod consistent_type_imports;
mod custom_event_name_casing;
mod define_emits_declaration;
mod define_macros_order;
pub(crate) mod define_props_declaration;
mod define_props_destructuring;
mod exports;
pub(crate) mod jsx_uses_vars;
mod linter;
pub(crate) mod macro_validity;
mod no_arrow_functions_in_watch;
mod no_async_in_computed;
pub(crate) mod no_boolean_default;
mod no_computed_properties_in_data;
mod no_deep_destructure_in_props;
mod no_deprecated_data_object_declaration;
pub(crate) mod no_deprecated_delete_set;
mod no_deprecated_destroyed_lifecycle;
pub(crate) mod no_deprecated_dollar_listeners_api;
pub(crate) mod no_deprecated_dollar_scopedslots_api;
pub(crate) mod no_deprecated_events_api;
mod no_deprecated_model_definition;
pub(crate) mod no_deprecated_props_default_this;
pub(crate) mod no_deprecated_vue_config_keycodes;
pub(crate) mod no_dupe_keys;
mod no_duplicate_attr_inheritance;
mod no_export_in_script_setup;
mod no_expose_after_await;
mod no_get_current_instance;
mod no_import_compiler_macros;
mod no_internal_imports;
mod no_lifecycle_after_await;
mod no_multiple_slot_args;
pub(crate) mod no_next_tick;
mod no_nuxt_config_test_key;
mod no_options_api;
mod no_page_meta_runtime_values;
mod no_potential_component_option_typo;
mod no_reactive_destructure;
mod no_ref_as_operand;
mod no_ref_object_reactivity_loss;
mod no_reserved_identifiers;
mod no_reserved_keys;
pub(crate) mod no_restricted_globals;
pub(crate) mod no_restricted_members;
mod no_setup_props_reactivity_loss;
pub(crate) mod no_side_effects_in_computed;
mod no_template_ref_outside_instance;
mod no_this_in_before_route_enter;
pub(crate) mod no_top_level_ref_in_script;
pub(crate) mod no_unstable_nested_components;
mod no_use_computed_property_like_method;
mod no_watch_after_await;
mod no_with_defaults;
mod nuxt_config_keys_order;
mod one_component_per_file;
mod order_in_components;
mod pinia_prefer_store_to_refs;
pub(crate) mod prefer_computed;
mod prefer_define_options;
mod prefer_import_from_vue;
pub(crate) mod prefer_import_meta;
pub(crate) mod prefer_ref_over_reactive;
pub(crate) mod prefer_use_attrs;
mod prefer_use_id;
pub(crate) mod prefer_use_slots;
pub(crate) mod prefer_use_template_ref;
pub(crate) mod props_emits;
mod require_define_component;
pub(crate) mod require_explicit_slots;
pub(crate) mod require_expose;
pub(crate) mod require_function_return_type;
mod require_prop_type_constructor;
mod require_render_return;
mod require_slots_as_functions;
pub(crate) mod require_symbol_provide;
mod require_typed_ref;
mod return_in_computed_property;
pub(crate) mod setup_macros;
mod sfc_context;
mod template_component_bindings;
pub(crate) mod template_scan;
mod valid_define_emits;
mod valid_define_options;
mod valid_define_props;
mod valid_model_definition;
mod valid_next_tick;
pub(crate) mod vue_object;
pub(crate) mod vue_router_prefer_named_push;
mod vue_test_utils_no_html_snapshot;

use oxc_allocator::Allocator;
use oxc_ast::ast::Program;
use oxc_parser::Parser;
use oxc_span::SourceType;

use crate::diagnostic::{LintDiagnostic, Severity};

pub use crate::script_pass::PassRule;
pub use exports::*;
pub(crate) use jsx_uses_vars::jsx_referenced_names;
pub use no_dupe_keys::NoDupeKeysModuleScript;
pub use props_emits::EmitsModuleScript;
pub(crate) use props_emits::collect_options_props;
pub use sfc_context::SfcScriptContext;
pub(crate) use sfc_context::{TemplateSideReads, UnboundRead};
pub use template_component_bindings::TemplateComponentBindings;

/// Metadata for a script-level rule
pub struct ScriptRuleMeta {
    /// Rule name (e.g., "script/prefer-import-from-vue")
    pub name: &'static str,
    /// Rule description
    pub description: &'static str,
    /// Default severity (if enabled)
    pub default_severity: Severity,
}

/// Result of linting a script block
#[derive(Debug, Default)]
pub struct ScriptLintResult {
    /// Diagnostics emitted while checking the script block.
    pub diagnostics: Vec<LintDiagnostic>,
    /// Number of error-severity diagnostics.
    pub error_count: usize,
    /// Number of warning-severity diagnostics.
    pub warning_count: usize,
}

impl ScriptLintResult {
    /// Append a diagnostic and update the severity totals.
    pub fn add_diagnostic(&mut self, diagnostic: LintDiagnostic) {
        match diagnostic.severity {
            Severity::Error => self.error_count += 1,
            Severity::Warning => self.warning_count += 1,
        }
        self.diagnostics.push(diagnostic);
    }

    /// Append another result's diagnostics and totals, in order.
    pub(crate) fn extend(&mut self, other: ScriptLintResult) {
        self.error_count += other.error_count;
        self.warning_count += other.warning_count;
        self.diagnostics.extend(other.diagnostics);
    }

    /// Return whether at least one error diagnostic was emitted.
    pub fn has_errors(&self) -> bool {
        self.error_count > 0
    }

    /// Return whether at least one warning diagnostic was emitted.
    pub fn has_warnings(&self) -> bool {
        self.warning_count > 0
    }
}

/// Resolve the [`SourceType`] used for parsing script blocks.
///
/// All built-in script rules parse with TypeScript semantics (`component.ts`),
/// which yields a non-JSX standard TypeScript source type. This is shared so a
/// single oxc parse can be reused across every rule.
#[inline]
pub(crate) fn script_source_type() -> SourceType {
    SourceType::from_path("component.ts").unwrap_or_else(|_| SourceType::ts())
}

/// Trait for script-level lint rules
pub trait ScriptRule: Send + Sync {
    /// Get rule metadata
    fn meta(&self) -> &'static ScriptRuleMeta;

    /// Check the script content (`source`) at the given `offset`, accumulating
    /// diagnostics into `result`.
    ///
    /// This is a thin wrapper that parses the source once and delegates to
    /// [`ScriptRule::check_program`]. Rules that rely on an oxc parse override
    /// `check_program` instead so a shared parse can be reused by
    /// [`ScriptLinter::lint`]; byte-only rules override `check` directly.
    fn check(&self, source: &str, offset: usize, result: &mut ScriptLintResult) {
        let allocator = Allocator::default();
        let parsed = Parser::new(&allocator, source, script_source_type()).parse();
        if parsed.panicked || !parsed.diagnostics.is_empty() {
            return;
        }
        self.check_program(&parsed.program, source, offset, result);
    }

    /// Check an already-parsed script program. AST-based rules override this
    /// (and [`ScriptRule::uses_ast`]) to reuse the shared parse from
    /// [`ScriptLinter::lint`]; byte-only rules leave it as the default no-op.
    fn check_program<'a>(
        &self,
        program: &'a Program<'a>,
        source: &str,
        offset: usize,
        result: &mut ScriptLintResult,
    ) {
        let _ = (program, source, offset, result);
    }

    /// Check an already-parsed script program together with cross-block SFC
    /// context (see [`SfcScriptContext`]).
    ///
    /// Every AST-rule dispatch goes through this variant (the SFC engine passes
    /// real context, standalone entry points the empty default), so a rule that
    /// correlates script declarations with `<template>` usage overrides it
    /// instead of [`ScriptRule::check_program`]. The default delegates to
    /// `check_program`, keeping single-block rules unchanged; a rule overriding
    /// it must also override `check_program` to delegate here with an empty
    /// context so the parse-owning [`ScriptRule::check`] path stays functional.
    fn check_program_with_sfc<'a>(
        &self,
        program: &'a Program<'a>,
        source: &str,
        offset: usize,
        sfc: SfcScriptContext<'_>,
        result: &mut ScriptLintResult,
    ) {
        let _ = sfc;
        self.check_program(program, source, offset, result);
    }

    /// This rule's state for the shared script traversal ([`crate::script_pass`]).
    ///
    /// A rule returning `Some` is checked by the pass wherever its
    /// [`ScriptRule::check_program_with_sfc`] would have run, with identical
    /// diagnostics; it must not also need any other part of that method.
    fn pass_rule<'a>(
        &'a self,
        program: &'a Program<'a>,
        source: &'a str,
        offset: usize,
        sfc: SfcScriptContext<'a>,
    ) -> Option<PassRule<'a>> {
        let _ = (program, source, offset, sfc);
        None
    }

    /// Check an SFC that has a template but no script block.
    ///
    /// Rules whose evidence can live entirely in the template use this hook
    /// instead of requiring the dispatcher to manufacture an empty script
    /// program. The default is deliberately silent.
    fn check_scriptless_sfc(&self, sfc: SfcScriptContext<'_>, result: &mut ScriptLintResult) {
        let _ = (sfc, result);
    }

    /// Whether this rule needs a validated template AST for a scriptless SFC.
    #[inline]
    fn runs_on_scriptless_sfc(&self) -> bool {
        false
    }

    /// Actual configured native SFC capability; default refusal prevents namesake admission.
    fn as_native_sfc_setup_rule(&self) -> Option<&dyn crate::native::sfc::NativeSfcSetupRule> {
        None
    }

    /// Actual return-validator capability. Namesake configured rules preserve
    /// their existing dispatch and cannot request a sibling-module parse.
    fn as_setup_emits_validator(&self) -> Option<&ReturnInEmitsValidator> {
        None
    }

    /// Actual runtime props capability; configured namesakes keep default dispatch.
    fn as_setup_props_defaults(&self) -> Option<&NoRequiredPropWithDefault> {
        None
    }

    /// Actual destructure capability; configured namesakes retain default dispatch.
    fn as_setup_props_destructure(&self) -> Option<&NoDeepDestructureInProps> {
        None
    }

    /// Actual duplicate-key capability; configured namesakes retain default dispatch.
    fn as_setup_dupe_keys(&self) -> Option<&NoDupeKeys> {
        None
    }

    /// AST rules return true for shared check_program/check_program_with_sfc
    /// dispatch; byte-only rules return false.
    #[inline]
    fn uses_ast(&self) -> bool {
        false
    }

    /// Whether this rule reads [`SfcScriptContext::template_surface`].
    ///
    /// The template parses at most once, only if an enabled rule returns true.
    /// Otherwise this rule receives `template_surface: None` and no unused scan runs.
    #[inline]
    fn uses_template_ast(&self) -> bool {
        false
    }

    /// An independent template check, run once per validated SFC template even
    /// when the file has no script. This is separate from cross-block checks.
    fn template_check(&self) -> Option<&dyn ScriptTemplateRule> {
        None
    }

    /// Whether this rule runs against `<script setup>` blocks (defaults to `true`).
    #[inline]
    fn runs_on_script_setup(&self) -> bool {
        true
    }

    /// An unescaped spelling required by every diagnostic from this standalone rule.
    /// Aliases must require the spelling at their declaration. Rules without that
    /// guarantee inspect their original Program on every successful parse.
    #[cfg(feature = "authored-script-rules")]
    fn required_authored_spelling(&self) -> Option<&'static str> {
        None
    }
}

/// A configured script rule's independent template capability.
/// Implementations consume only the parser-owned, bounded lexical packet.
pub trait ScriptTemplateRule {
    /// Check template references against bindings from the associated script blocks.
    fn check_template(
        &self,
        references: &vize_croquis::drawer::TemplateReferences,
        component_bindings: &TemplateComponentBindings,
        offset: u32,
        result: &mut ScriptLintResult,
    );
}

/// Linter for script blocks
pub struct ScriptLinter {
    rules: Vec<Box<dyn ScriptRule>>,
}

#[cfg(test)]
mod tests;

// Couple the opt-in scan's required spelling to the concrete rule that owns
// the metadata. A custom rule can reuse a name without acquiring this capability.
macro_rules! rule_with_authored_spelling {
    ($meta:ident, $spelling:literal) => {
        fn meta(&self) -> &'static super::ScriptRuleMeta {
            &$meta
        }

        #[cfg(feature = "authored-script-rules")]
        fn required_authored_spelling(&self) -> Option<&'static str> {
            Some($spelling)
        }
    };
}
use rule_with_authored_spelling;
