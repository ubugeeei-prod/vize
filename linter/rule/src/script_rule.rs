//! The trait of a script rule and what its callbacks receive.

mod setup_checks;
mod sfc_context;
mod template_component_bindings;

use oxc_allocator::Allocator;
use oxc_ast::ast::Program;
use oxc_parser::Parser;
use oxc_span::SourceType;

use crate::diagnostic::{LintDiagnostic, Severity};

pub use setup_checks::{
    EmitsModuleScript, NoDupeKeysModuleScript, SetupDupeKeys, SetupEmitsValidator,
    SetupPropsDefaults, SetupPropsDestructure,
};
pub use sfc_context::SfcScriptContext;
pub use sfc_context::{TemplateSideReads, UnboundRead};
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
pub fn script_source_type() -> SourceType {
    SourceType::from_path("component.ts").unwrap_or_else(|_| SourceType::ts())
}

/// Project context supplied to configured standalone-module callbacks.
pub struct ModuleScriptContext<'a> {
    /// Real module path used to resolve project-owned resources.
    pub filename: &'a str,
    /// Help policy selected by the host.
    pub help_level: crate::diagnostic::HelpLevel,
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

    /// Check a standalone module with its real filename and host help policy.
    /// Configured rules that read project files can resolve them beside this
    /// module. Existing callbacks retain their original dispatch by default.
    fn check_module_program<'a>(
        &self,
        program: &'a Program<'a>,
        source: &str,
        offset: usize,
        context: ModuleScriptContext<'_>,
        result: &mut ScriptLintResult,
    ) {
        let _ = context;
        self.check_program(program, source, offset, result);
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
    fn as_setup_emits_validator(&self) -> Option<&dyn SetupEmitsValidator> {
        None
    }

    /// Actual runtime props capability; configured namesakes keep default dispatch.
    fn as_setup_props_defaults(&self) -> Option<&dyn SetupPropsDefaults> {
        None
    }

    /// Actual destructure capability; configured namesakes retain default dispatch.
    fn as_setup_props_destructure(&self) -> Option<&dyn SetupPropsDestructure> {
        None
    }

    /// Actual duplicate-key capability; configured namesakes retain default dispatch.
    fn as_setup_dupe_keys(&self) -> Option<&dyn SetupDupeKeys> {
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
    /// The component-context name this rule looks for. References are only
    /// collected for a template that can spell it.
    fn reference_name(&self) -> &'static str;

    /// Check template references against bindings from the associated script blocks.
    fn check_template(
        &self,
        references: &vize_semantic::drawer::TemplateReferences,
        component_bindings: &TemplateComponentBindings,
        offset: u32,
        result: &mut ScriptLintResult,
    );
}
