//! Pending configured diagnostics can name only this owner's checked attributes.

pub use super::NativeSfcTemplateOwner;
use crate::diagnostic::{HelpLevel, LintDiagnostic, Severity};
use crate::lint_result::LintResult;
use crate::native::NativeLintPolicy;
use crate::native::template::{
    NativeTemplateAttribute, NativeTemplateAttributeKind, NativeTemplateLintRefusal as Refusal,
};
use vize_i18n::{Locale, t, t_fmt};
use vize_shared_lib::{String, config::VueVersion};

/// Reporting context sealed to one authenticated template-only SFC owner.
pub struct NativeSfcTemplateLintContext<'o, 'a> {
    policy: NativeLintPolicy<'o>,
    owner: &'o NativeSfcTemplateOwner<'a>,
    filename: &'o str,
    pub(in crate::native) current_rule: &'static str,
    pub(in crate::native) default_severity: Severity,
    pub(in crate::native) diagnostics: Vec<LintDiagnostic>,
}

impl<'o, 'a> NativeSfcTemplateLintContext<'o, 'a> {
    pub(in crate::native) fn new(
        policy: NativeLintPolicy<'o>,
        owner: &'o NativeSfcTemplateOwner<'a>,
        filename: &'o str,
    ) -> Self {
        Self {
            policy,
            owner,
            filename,
            current_rule: "",
            default_severity: Severity::Error,
            diagnostics: Vec::new(),
        }
    }

    /// Returns the authenticated template-only SFC owner.
    #[must_use]
    pub fn owner(&self) -> &'o NativeSfcTemplateOwner<'a> {
        self.owner
    }
    /// Returns the caller-provided filename used for reporting.
    #[must_use]
    pub fn filename(&self) -> &'o str {
        self.filename
    }
    /// Returns the complete original SFC source.
    #[must_use]
    pub fn source(&self) -> &'a str {
        self.owner.source()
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

    /// Report the name of a checked static attribute owned by this original
    /// selected component. No caller range or detached name can mint output.
    ///
    /// ```compile_fail
    /// use vize_shared_lib::Span;
    /// use vize_linter_rule::native::sfc::NativeSfcTemplateLintContext;
    /// fn raw(context: &mut NativeSfcTemplateLintContext<'_, '_>) {
    ///     context.error_attribute_name_with_help(Span::new(15, 19), "message", &[], "help");
    /// }
    /// ```
    pub fn error_attribute_name_with_help(
        &mut self,
        attribute: &NativeTemplateAttribute<'_, 'a>,
        message_key: &str,
        variables: &[(&str, &str)],
        help_key: &str,
    ) -> Result<(), Refusal> {
        let component = self.owner.template().component();
        if !core::ptr::eq(attribute.original().component(), component) {
            return Err(Refusal::SourceMismatch);
        }
        let NativeTemplateAttributeKind::Static { name, .. } = attribute.kind() else {
            return Err(Refusal::UnsupportedAttribute {
                span: attribute.range(),
            });
        };
        if attribute.original().surface().name.text != name {
            return Err(Refusal::SourceMismatch);
        }
        let range = crate::native::attribute::span(component.block(), name)?;
        if range.start != attribute.range().start || range.end > attribute.range().end {
            return Err(Refusal::SourceMismatch);
        }
        let mut diagnostic = LintDiagnostic::error(
            self.current_rule,
            t_fmt(self.policy.locale, message_key, variables),
            range.start,
            range.end,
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
