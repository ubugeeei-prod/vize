//! The actual configured predicate over the unchanged strict bare owner.

use super::NoRestrictedHtmlElements;
use vize_ir_l1::markup::ComponentTagAnalysis;
use vize_linter_rule::native::template::{
    NativeTemplateAttributeProfile as Profile, NativeTemplateElement, NativeTemplateLintContext,
    NativeTemplateLintRefusal as Refusal, NativeTemplateRule,
};

impl NativeTemplateRule for NoRestrictedHtmlElements {
    fn reports_in_template_order(&self) -> bool {
        true
    }

    fn attribute_profile(&self) -> Profile {
        Profile::Bindings
    }

    fn run_on_template<'a>(
        &self,
        context: &mut NativeTemplateLintContext<'_, 'a>,
        owner: &ComponentTagAnalysis<'a>,
    ) -> Result<(), Refusal> {
        if !core::ptr::eq(context.owner(), owner) {
            return Err(Refusal::SourceMismatch);
        }
        Ok(())
    }

    fn run_on_element<'a>(
        &self,
        context: &mut NativeTemplateLintContext<'_, 'a>,
        element: &NativeTemplateElement<'_, 'a>,
    ) -> Result<(), Refusal> {
        if !core::ptr::eq(context.owner().component(), element.original().component()) {
            return Err(Refusal::SourceMismatch);
        }
        // Strict admission already proves an ordinary HTML element. The same
        // configured first-match predicate serves every supported backend.
        if let Some(message) = self.message_for(element.original().surface().tag()) {
            context.warn_element_opening(element, message)?;
        }
        Ok(())
    }
}
