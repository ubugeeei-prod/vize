//! Configured pending findings sealed to this genuine original SFC owner.

use super::{NativeSfcLintOwner, NativeSfcLintRefusal, NativeSfcSetup};
use crate::diagnostic::{HelpLevel, LintDiagnostic, Severity};
use crate::lint_result::LintResult;
use crate::native::NativeLintPolicy;
use vize_i18n::{Locale, t, t_fmt};
use vize_shared_lib::{String, config::VueVersion};

/// Reporting context sealed to one authenticated native SFC owner.
pub struct NativeSfcLintContext<'o, 'a> {
    policy: NativeLintPolicy<'o>,
    owner: &'o NativeSfcLintOwner<'a>,
    filename: &'o str,
    pub(in crate::native) current_rule: &'static str,
    pub(in crate::native) default_severity: Severity,
    diagnostics: Vec<LintDiagnostic>,
}

impl<'o, 'a> NativeSfcLintContext<'o, 'a> {
    pub(in crate::native) fn new(
        policy: NativeLintPolicy<'o>,
        owner: &'o NativeSfcLintOwner<'a>,
        filename: &'o str,
    ) -> Self {
        Self {
            policy,
            owner,
            filename,
            current_rule: "",
            default_severity: Severity::Warning,
            diagnostics: Vec::new(),
        }
    }
    /// Returns the authenticated SFC owner for the current lint run.
    #[must_use]
    pub fn owner(&self) -> &'o NativeSfcLintOwner<'a> {
        self.owner
    }
    /// Returns the complete original SFC source.
    #[must_use]
    pub fn source(&self) -> &'a str {
        self.owner.source()
    }
    /// Returns the caller-provided filename used for reporting.
    #[must_use]
    pub fn filename(&self) -> &'o str {
        self.filename
    }
    /// Returns the locale configured for diagnostic messages.
    #[must_use]
    pub fn locale(&self) -> Locale {
        self.policy.locale
    }
    /// Returns the configured diagnostic help level.
    #[must_use]
    pub fn help_level(&self) -> HelpLevel {
        self.policy.help_level
    }
    /// Returns the explicitly requested Vue version, if any.
    #[must_use]
    pub fn requested_vue_version(&self) -> Option<VueVersion> {
        self.policy.requested_vue_version
    }
    /// Returns the explicitly requested Vapor mode, if any.
    #[must_use]
    pub fn requested_vapor_mode(&self) -> Option<bool> {
        self.policy.requested_vapor_mode
    }

    /// Report at the original setup block's source point with configured
    /// locale/help/severity. Only this owner's sealed whole setup grants it.
    /// Arbitrary spans and a foreign same-buffer setup cannot mint findings.
    ///
    /// ```compile_fail
    /// use vize_shared_lib::Span;
    /// use vize_linter_rule::native::sfc::NativeSfcLintContext;
    /// fn raw(context: &mut NativeSfcLintContext<'_, '_>) {
    ///     context.warn_setup_with_help(Span::new(0, 1), "message", &[], "help");
    /// }
    /// ```
    /// A raw same-buffer semantic view is not the sealed SFC owner capability:
    /// ```compile_fail
    /// use vize_ir_l2::lang::js::VueSetup;
    /// use vize_linter_rule::native::sfc::NativeSfcLintContext;
    /// fn detached<'a>(context: &mut NativeSfcLintContext<'_, 'a>,
    ///     setup: &VueSetup<'_, '_, '_, 'a>) {
    ///     context.warn_setup_with_help(setup, "message", &[], "help");
    /// }
    /// ```
    pub fn warn_setup_with_help(
        &mut self,
        setup: &NativeSfcSetup<'_, 'a>,
        message_key: &str,
        variables: &[(&str, &str)],
        help_key: &str,
    ) -> Result<(), NativeSfcLintRefusal> {
        if !core::ptr::eq(setup.owner(), self.owner) {
            return Err(NativeSfcLintRefusal::SourceMismatch);
        }
        let point = setup.semantic().source().start();
        let mut diagnostic = LintDiagnostic::warn(
            self.current_rule,
            t_fmt(self.policy.locale, message_key, variables),
            point,
            point,
        );
        diagnostic.severity = self
            .policy
            .severity_overrides
            .get(self.current_rule)
            .copied()
            .unwrap_or(self.default_severity);
        diagnostic.help = self
            .policy
            .help_level
            .process(t(self.policy.locale, help_key).as_ref());
        self.diagnostics.push(diagnostic);
        Ok(())
    }
    pub(in crate::native) fn finish(self) -> LintResult {
        let error_count = self
            .diagnostics
            .iter()
            .filter(|d| d.severity == Severity::Error)
            .count();
        let warning_count = self
            .diagnostics
            .iter()
            .filter(|d| d.severity == Severity::Warning)
            .count();
        LintResult {
            filename: String::new(self.filename),
            diagnostics: self.diagnostics,
            error_count,
            warning_count,
        }
    }
}
