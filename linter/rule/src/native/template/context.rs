//! Original configured product output at the native callback host boundary.

use super::{
    NativeTemplateAttribute, NativeTemplateClosedSelect, NativeTemplateClosedTextarea,
    NativeTemplateElement, NativeTemplateFirstOption, NativeTemplateLintRefusal,
    NativeTemplateOptionValue, NativeTemplateOwnerProfile,
};
use crate::diagnostic::{HelpLevel, LintDiagnostic, Severity};
use crate::lint_result::LintResult;
use crate::native::NativeLintPolicy;
use vize_i18n::{Locale, t, t_fmt};
use vize_ir_l1::markup::ComponentTagAnalysis;
use vize_shared_lib::{SmallVec, Span, String, config::VueVersion};

pub mod event;
mod formatted_attribute;
mod plain;
pub use event::{NativeTemplateEventModifier, NativeTemplateEventModifiers};

/// Normal configured output from the genuine original bare component.
/// The constructor and unfinished findings are private to the native driver.
/// Inline comment suppression is not inferred; the initial driver refuses it.
pub struct NativeTemplateLintContext<'o, 'a> {
    policy: NativeLintPolicy<'o>,
    root: &'o ComponentTagAnalysis<'a>,
    filename: &'o str,
    pub(in crate::native) current_rule: &'static str,
    pub(in crate::native) current_owner_profile: NativeTemplateOwnerProfile,
    pub(in crate::native) current_callback: Option<usize>,
    pub(in crate::native) template_callbacks: SmallVec<[usize; 4]>,
    pub(in crate::native) in_template_callback: bool,
    template_diagnostics: Vec<(usize, LintDiagnostic)>,
    diagnostics: Vec<LintDiagnostic>,
}

impl<'o, 'a> NativeTemplateLintContext<'o, 'a> {
    pub(in crate::native) fn new(
        policy: NativeLintPolicy<'o>,
        root: &'o ComponentTagAnalysis<'a>,
        filename: &'o str,
    ) -> Self {
        Self {
            policy,
            root,
            filename,
            current_rule: "",
            current_owner_profile: NativeTemplateOwnerProfile::Strict,
            current_callback: None,
            template_callbacks: SmallVec::new(),
            in_template_callback: false,
            template_diagnostics: Vec::new(),
            diagnostics: Vec::new(),
        }
    }

    /// Returns the authenticated original bare-template owner.
    #[must_use]
    pub fn owner(&self) -> &'o ComponentTagAnalysis<'a> {
        self.root
    }
    /// Returns the caller-provided filename used for reporting.
    #[must_use]
    pub fn filename(&self) -> &'o str {
        self.filename
    }
    /// Returns the complete original template source.
    #[must_use]
    pub fn source(&self) -> &'a str {
        self.root.component().block().source()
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

    /// Report the original standalone root warning at its source point.
    /// The unchanged registered parser's root location is the point 0..0.
    /// The complete original block and configured rule instance stay owned;
    /// labels/fixes are absent for this root-only warning capability.
    pub fn warn_root_with_help(
        &mut self,
        message_key: &str,
        variables: &[(&str, &str)],
        help_key: &str,
    ) {
        let point = self.root.component().block().start();
        self.warn_with_help(Span::new(point, point), message_key, variables, help_key);
    }

    /// Report only from a sealed checked attribute of this actual bare owner.
    /// Equal source buffers/spans cannot substitute for component identity.
    ///
    /// ```compile_fail
    /// use vize_shared_lib::Span;
    /// use vize_linter_rule::native::template::NativeTemplateLintContext;
    /// fn raw(context: &mut NativeTemplateLintContext<'_, '_>) {
    ///     context.warn_attribute_with_help(Span::new(0, 1), "message", &[], "help");
    /// }
    /// ```
    pub fn warn_attribute_with_help(
        &mut self,
        attribute: &NativeTemplateAttribute<'_, 'a>,
        message_key: &str,
        variables: &[(&str, &str)],
        help_key: &str,
    ) -> Result<(), NativeTemplateLintRefusal> {
        if !core::ptr::eq(attribute.original().component(), self.root.component()) {
            return Err(NativeTemplateLintRefusal::SourceMismatch);
        }
        self.warn_with_help(attribute.range(), message_key, variables, help_key);
        Ok(())
    }

    /// Report a checked whole attribute with an Error default. This grants no
    /// raw range or foreign-owner authority; configured severity still wins.
    ///
    /// ```compile_fail
    /// use vize_shared_lib::Span;
    /// use vize_linter_rule::native::template::NativeTemplateLintContext;
    /// fn raw(context: &mut NativeTemplateLintContext<'_, '_>) {
    ///     context.error_attribute_with_help(Span::new(0, 1), "message", &[], "help");
    /// }
    /// ```
    pub fn error_attribute_with_help(
        &mut self,
        attribute: &NativeTemplateAttribute<'_, 'a>,
        message_key: &str,
        variables: &[(&str, &str)],
        help_key: &str,
    ) -> Result<(), NativeTemplateLintRefusal> {
        if !core::ptr::eq(attribute.original().component(), self.root.component()) {
            return Err(NativeTemplateLintRefusal::SourceMismatch);
        }
        self.report_with_help(
            Severity::Error,
            attribute.range(),
            message_key,
            variables,
            help_key,
        );
        Ok(())
    }

    /// Report the complete checked opening of a genuine void/self-closing
    /// element. A caller's span, a foreign owner or a nonvoid extent cannot
    /// stand in for this original checked header.
    ///
    /// ```compile_fail
    /// use vize_shared_lib::Span;
    /// use vize_linter_rule::native::template::NativeTemplateLintContext;
    /// fn raw(context: &mut NativeTemplateLintContext<'_, '_>) {
    ///     context.warn_void_element_with_help(Span::new(0, 7), "message", &[], "help");
    /// }
    /// ```
    pub fn warn_void_element_with_help(
        &mut self,
        element: &NativeTemplateElement<'_, 'a>,
        message_key: &str,
        variables: &[(&str, &str)],
        help_key: &str,
    ) -> Result<(), NativeTemplateLintRefusal> {
        let original = element.original();
        let range = self.element_opening_range(element)?;
        if !matches!(
            original.surface().close,
            vize_ir_l1::markup::ElementClose::NotExpected
        ) {
            return Err(NativeTemplateLintRefusal::UnsupportedContext { span: range });
        }
        self.warn_with_help(range, message_key, variables, help_key);
        Ok(())
    }

    /// Read the complete opening of this context's genuine checked element.
    /// This observation grants no diagnostic or source-grammar admission.
    pub fn element_opening_range(
        &self,
        element: &NativeTemplateElement<'_, 'a>,
    ) -> Result<Span, NativeTemplateLintRefusal> {
        let original = element.original();
        if !core::ptr::eq(original.component(), self.root.component()) {
            return Err(NativeTemplateLintRefusal::SourceMismatch);
        }
        Ok(crate::native::header::opening_range(original)?)
    }

    /// Report only this callback's admitted closed select, at its opening.
    /// The grammar proof cannot be replaced by a raw range or foreign owner.
    pub fn warn_select_with_help(
        &mut self,
        owner: &NativeTemplateClosedSelect<'_, '_, 'a>,
        message_key: &str,
        variables: &[(&str, &str)],
        help_key: &str,
    ) -> Result<(), NativeTemplateLintRefusal> {
        let range = self.select_opening_range(owner)?;
        self.warn_with_help(range, message_key, variables, help_key);
        Ok(())
    }

    /// Check both original ownership and this actual callback's capability.
    /// Even a hidden/labelled select must establish this before returning clean.
    pub fn select_opening_range(
        &self,
        owner: &NativeTemplateClosedSelect<'_, '_, 'a>,
    ) -> Result<Span, NativeTemplateLintRefusal> {
        let range = self.element_opening_range(owner.element)?;
        if !self.current_owner_profile.allows_select() {
            return Err(NativeTemplateLintRefusal::UnsupportedContext { span: range });
        }
        Ok(range)
    }

    /// Authenticate even clean textarea outcomes against the frozen callback.
    pub fn textarea_opening_range(
        &self,
        owner: &NativeTemplateClosedTextarea<'_, '_, 'a>,
    ) -> Result<Span, NativeTemplateLintRefusal> {
        let range = self.element_opening_range(owner.element)?;
        if self.current_owner_profile != NativeTemplateOwnerProfile::ClosedSelectAndTextarea {
            return Err(NativeTemplateLintRefusal::UnsupportedContext { span: range });
        }
        Ok(range)
    }

    /// Report the original textarea opening, never its opaque body extent.
    pub fn warn_textarea_with_help(
        &mut self,
        owner: &NativeTemplateClosedTextarea<'_, '_, 'a>,
        message_key: &str,
        variables: &[(&str, &str)],
        help_key: &str,
    ) -> Result<(), NativeTemplateLintRefusal> {
        let range = self.textarea_opening_range(owner)?;
        self.warn_with_help(range, message_key, variables, help_key);
        Ok(())
    }

    /// Issue the completed select's first-header token to this callback.
    /// No first option means proven absence in the complete bounded grammar.
    pub fn first_option<'s, 'e>(
        &self,
        owner: &NativeTemplateClosedSelect<'s, 'e, 'a>,
    ) -> Result<Option<NativeTemplateFirstOption<'s, 'e, 'a>>, NativeTemplateLintRefusal> {
        let range = self.select_opening_range(owner)?;
        let issuer = self.callback_issuer(range)?;
        Ok(owner
            .element
            .first_option_data()
            .map(|data| NativeTemplateFirstOption { data, issuer }))
    }

    /// Returns the first option's original value syntax after authenticating its token.
    pub fn first_option_value(
        &self,
        owner: &NativeTemplateClosedSelect<'_, '_, 'a>,
        option: &NativeTemplateFirstOption<'_, '_, 'a>,
    ) -> Result<NativeTemplateOptionValue<'a>, NativeTemplateLintRefusal> {
        self.first_option_opening_range(owner, option)?;
        Ok(option.data.value)
    }

    /// Equal spans/values, another select in this component or another
    /// callback's token cannot replace this actual stored first header.
    pub fn first_option_opening_range(
        &self,
        owner: &NativeTemplateClosedSelect<'_, '_, 'a>,
        option: &NativeTemplateFirstOption<'_, '_, 'a>,
    ) -> Result<Span, NativeTemplateLintRefusal> {
        let range = self.select_opening_range(owner)?;
        if option.issuer != self.callback_issuer(range)?
            || !core::ptr::eq(option.data.component, self.root.component())
            || !core::ptr::eq(option.data.select, owner.element.original().surface())
            || owner
                .element
                .first_option_data()
                .is_none_or(|data| !core::ptr::eq(data, option.data))
        {
            return Err(NativeTemplateLintRefusal::SourceMismatch);
        }
        Ok(option.data.opening)
    }

    /// Reports the authenticated first option at its original opening range.
    pub fn warn_first_option_with_help(
        &mut self,
        owner: &NativeTemplateClosedSelect<'_, '_, 'a>,
        option: &NativeTemplateFirstOption<'_, '_, 'a>,
        message_key: &str,
        help_key: &str,
    ) -> Result<(), NativeTemplateLintRefusal> {
        let range = self.first_option_opening_range(owner, option)?;
        self.warn_with_help(range, message_key, &[], help_key);
        Ok(())
    }

    fn callback_issuer(&self, range: Span) -> Result<(usize, usize), NativeTemplateLintRefusal> {
        let ordinal = self
            .current_callback
            .ok_or(NativeTemplateLintRefusal::UnsupportedContext { span: range })?;
        // The private ordinal comes from the frozen actual enabled callback
        // vector. Linter identity prevents reuse across distinct registries.
        Ok((self.policy.issuer, ordinal))
    }

    fn warn_with_help(
        &mut self,
        range: Span,
        message_key: &str,
        variables: &[(&str, &str)],
        help_key: &str,
    ) {
        self.report_with_help(Severity::Warning, range, message_key, variables, help_key);
    }

    fn report_with_help(
        &mut self,
        default_severity: Severity,
        range: Span,
        message_key: &str,
        variables: &[(&str, &str)],
        help_key: &str,
    ) {
        self.report_translated_with_help(
            default_severity,
            range,
            t_fmt(self.policy.locale, message_key, variables),
            t(self.policy.locale, help_key).as_ref(),
        );
    }

    fn report_translated_with_help(
        &mut self,
        default_severity: Severity,
        range: Span,
        message: impl Into<String>,
        help: &str,
    ) {
        self.report_translated(default_severity, range, message, Some(help));
    }

    fn report_translated(
        &mut self,
        default_severity: Severity,
        range: Span,
        message: impl Into<String>,
        help: Option<&str>,
    ) {
        let mut diagnostic =
            LintDiagnostic::warn(self.current_rule, message, range.start, range.end);
        diagnostic.severity = default_severity;
        diagnostic.help = help.and_then(|help| self.policy.help_level.process(help));
        if let Some(severity) = self.policy.severity_overrides.get(self.current_rule) {
            diagnostic.severity = *severity;
        }
        if !self.template_callbacks.is_empty()
            && let Some(rank) = self.current_callback
            && (self.in_template_callback || self.template_callbacks.contains(&rank))
        {
            self.template_diagnostics.push((rank, diagnostic));
        } else {
            self.diagnostics.push(diagnostic);
        }
    }

    pub(in crate::native) fn finish(mut self) -> LintResult {
        let diagnostics = if self.template_diagnostics.is_empty() {
            self.diagnostics
        } else {
            self.template_diagnostics.sort_by_key(|(rank, _)| *rank);
            self.template_diagnostics
                .into_iter()
                .map(|(_, diagnostic)| diagnostic)
                .chain(self.diagnostics)
                .collect()
        };
        let error_count = diagnostics
            .iter()
            .filter(|d| d.severity == Severity::Error)
            .count();
        let warning_count = diagnostics
            .iter()
            .filter(|d| d.severity == Severity::Warning)
            .count();
        LintResult {
            filename: String::new(self.filename),
            diagnostics,
            error_count,
            warning_count,
        }
    }
}
