//! Exact original syntax reporters for configured rules without help text.

use super::{NativeTemplateAttribute, NativeTemplateElement, NativeTemplateLintContext};
use crate::diagnostic::Severity;
use crate::native::template::{NativeTemplateAttributeKind, NativeTemplateLintRefusal};
use vize_shared_lib::String;

impl<'a> NativeTemplateLintContext<'_, 'a> {
    /// Warn at the original name of a genuine checked static attribute.
    /// Bindings, foreign owners and caller-provided ranges grant no authority.
    ///
    /// ```compile_fail
    /// use vize_shared_lib::Span;
    /// use vize_linter_rule::native::template::NativeTemplateLintContext;
    /// fn raw(context: &mut NativeTemplateLintContext<'_, '_>) {
    ///     context.warn_static_attribute_name(Span::new(0, 7), "message");
    /// }
    /// ```
    pub fn warn_static_attribute_name(
        &mut self,
        attribute: &NativeTemplateAttribute<'_, 'a>,
        message: impl Into<String>,
    ) -> Result<(), NativeTemplateLintRefusal> {
        if !core::ptr::eq(attribute.original().component(), self.root.component()) {
            return Err(NativeTemplateLintRefusal::SourceMismatch);
        }
        if !matches!(attribute.kind(), NativeTemplateAttributeKind::Static { .. }) {
            return Err(NativeTemplateLintRefusal::UnsupportedAttribute {
                span: attribute.range(),
            });
        }
        self.report_translated(Severity::Warning, attribute.name_range(), message, None);
        Ok(())
    }

    /// Warn at the original checked element opening, with no help text.
    /// This grants no broader source grammar or caller-selected range.
    ///
    /// ```compile_fail
    /// use vize_shared_lib::Span;
    /// use vize_linter_rule::native::template::NativeTemplateLintContext;
    /// fn raw(context: &mut NativeTemplateLintContext<'_, '_>) {
    ///     context.warn_element_opening(Span::new(0, 7), "message");
    /// }
    /// ```
    pub fn warn_element_opening(
        &mut self,
        element: &NativeTemplateElement<'_, 'a>,
        message: impl Into<String>,
    ) -> Result<(), NativeTemplateLintRefusal> {
        let range = self.element_opening_range(element)?;
        self.report_translated(Severity::Warning, range, message, None);
        Ok(())
    }
}
