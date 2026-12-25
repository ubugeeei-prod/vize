//! Original static-name findings, with binding expressions kept opaque.

use super::NoRestrictedStaticAttribute;
use vize_ir_l1::markup::ComponentTagAnalysis;
use vize_linter_rule::native::template::{
    NativeTemplateAttributeKind as Kind, NativeTemplateAttributeProfile as Profile,
    NativeTemplateElement, NativeTemplateLintContext, NativeTemplateLintRefusal as Refusal,
    NativeTemplateRule,
};

impl NativeTemplateRule for NoRestrictedStaticAttribute {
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
        for attribute in element.attributes() {
            let name = match attribute.kind() {
                Kind::Static { name, .. } => name,
                Kind::Bind { .. } | Kind::DynamicBind { .. } => continue,
                Kind::On { .. } => {
                    return Err(Refusal::UnsupportedAttribute {
                        span: attribute.range(),
                    });
                }
            };
            if let Some(message) = self.message_for(
                name,
                attribute.value(),
                element.original().surface().tag(),
                false,
            ) {
                context.warn_static_attribute_name(attribute, message)?;
            }
        }
        Ok(())
    }
}
