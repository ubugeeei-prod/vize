//! Callee operands are current-data roles, independent of prop names or source kind.
use super::{
    AdmissionFailure, Attached, Emitter, Kind, LegacyReason, Result, Source, SsrStringPayloadKind,
    SsrStringSegment, admit_value, plan_source, quoted_js_string, require_dynamic,
};
use vize_atelier_core::RuntimeHelper;
use vize_l0::{String, ToCompactString, cstr};
use vize_l2::op as l2;
use vize_l4::targets::dom::artifact::{TransformContent, decode_template_entities};

pub(in crate::l4::emit) fn admit_callee(
    component: &l2::ComponentOp<'_>,
    attached: &Attached<'_, '_>,
    owner: u32,
) -> Result<()> {
    let Some(expected) = component.callee.direct_value() else {
        return Ok(());
    };
    let segment = attached.first().ok_or(AdmissionFailure::Invalid(
        "component plan lost its direct callee",
    ))?;
    let Source::Callee(value) = segment.source else {
        return Err(AdmissionFailure::Invalid(
            "direct callee is not its owner's first attachment",
        ));
    };
    if segment.kind != Kind::ComponentCallee
        || !core::ptr::eq(value, expected)
        || Some(segment.fact) != owner.checked_add(1)
        || segment.span != value.span
        || plan_source(segment, SsrStringPayloadKind::Expression)? != value.expression.source()
    {
        return Err(AdmissionFailure::Invalid(
            "component callee segment lost its current operand or fact",
        ));
    }
    require_dynamic(segment)?;
    admit_value(Some(&value.expression))?;
    Ok(())
}

/// Remove only the actual dedicated callee or the exact current selector slot.
pub(in crate::l4::emit) fn without_callee<'r, 'a>(
    component: &l2::ComponentOp<'a>,
    attached: &Attached<'r, 'a>,
) -> Result<std::vec::Vec<SsrStringSegment<'r, 'a>>> {
    let invalid =
        |_| AdmissionFailure::Invalid("component selector does not name its current slot");
    let attribute = component.callee_attribute().map_err(invalid)?;
    let binding = component.callee_binding().map_err(invalid)?;
    let direct = component.callee.direct_value();
    let mut seen = 0;
    let mut foreign = false;
    let filtered = attached
        .iter()
        .copied()
        .filter(|segment| match segment.source {
            Source::Attribute(actual) => {
                !attribute.is_some_and(|selected| core::ptr::eq(actual, selected))
            }
            Source::Binding(actual) => {
                !binding.is_some_and(|selected| core::ptr::eq(actual, selected))
            }
            Source::Callee(actual) => {
                if direct.is_some_and(|selected| core::ptr::eq(actual, selected)) {
                    seen += 1;
                    false
                } else {
                    foreign = true;
                    true
                }
            }
            Source::Element(_)
            | Source::Component(_)
            | Source::Text(_)
            | Source::Interpolation(_)
            | Source::Comment(_)
            | Source::If(_)
            | Source::Branch(_)
            | Source::For(_)
            | Source::Slot(_) => true,
        })
        .collect();
    if foreign || seen != component.callee.attached_count() {
        return Err(AdmissionFailure::Invalid(
            "component plan repeated or replaced its direct callee",
        ));
    }
    Ok(filtered)
}

impl<'r, 'a> Emitter<'_, 'r, 'a, '_, '_, '_> {
    pub(in crate::l4::emit) fn value_callee(
        &mut self,
        component: &l2::ComponentOp<'a>,
        attached: &Attached<'_, '_>,
    ) -> Result<String> {
        match &component.callee {
            l2::ComponentCallee::DirectValue(value, _) => {
                let value = self.expr(&value.expression, TransformContent::Padded)?;
                // A comma expression remains one call argument. Parentheses do
                // not evaluate an operand or create a temporary closure.
                Ok(cstr!("({value})"))
            }
            l2::ComponentCallee::ResolvedAssetSlots(name)
            | l2::ComponentCallee::ResolvedAssetArray(name) => {
                self.ctx.use_core_helper(RuntimeHelper::ResolveComponent);
                let name = quoted_js_string(name);
                Ok(cstr!("_resolveComponent({name})"))
            }
            l2::ComponentCallee::RuntimeValue(value, _) => match value {
                l2::ComponentRuntimeValue::Fragment => {
                    self.ctx.use_core_helper(RuntimeHelper::Fragment);
                    Ok("_Fragment".to_compact_string())
                }
            },
            l2::ComponentCallee::FrameworkSelection(_) => self.dynamic_callee(component, attached),
            l2::ComponentCallee::Asset(_) => Err(AdmissionFailure::Invalid(
                "asset callee reached a value-only emitter",
            )),
        }
    }

    /// The original selector ABI, applied only to its designated current slot.
    fn dynamic_callee(
        &mut self,
        component: &l2::ComponentOp<'a>,
        attached: &Attached<'_, '_>,
    ) -> Result<String> {
        self.ctx
            .use_core_helper(RuntimeHelper::ResolveDynamicComponent);
        let invalid =
            |_| AdmissionFailure::Invalid("component selector does not name its current slot");
        let attribute = component.callee_attribute().map_err(invalid)?;
        let binding = component.callee_binding().map_err(invalid)?;
        let selected = attached
            .iter()
            .find(|segment| match segment.source {
                Source::Attribute(actual) => {
                    attribute.is_some_and(|selected| core::ptr::eq(actual, selected))
                }
                Source::Binding(actual) => {
                    binding.is_some_and(|selected| core::ptr::eq(actual, selected))
                }
                Source::Callee(_)
                | Source::Element(_)
                | Source::Component(_)
                | Source::Text(_)
                | Source::Interpolation(_)
                | Source::Comment(_)
                | Source::If(_)
                | Source::Branch(_)
                | Source::For(_)
                | Source::Slot(_) => false,
            })
            .ok_or(AdmissionFailure::Invalid(
                "component plan lost its selected attachment",
            ))?;
        let target = match selected.source {
            Source::Attribute(attr) => match attr.value {
                Some(value) => quoted_js_string(&decode_template_entities(value)),
                None => "true".to_compact_string(),
            },
            Source::Binding(l2::BindingOp::Bind(bind)) => {
                let value = bind.value.as_ref().ok_or(LegacyReason::Binding)?;
                self.expr(value, TransformContent::Decoded)?
            }
            Source::Binding(_)
            | Source::Callee(_)
            | Source::Element(_)
            | Source::Component(_)
            | Source::Text(_)
            | Source::Interpolation(_)
            | Source::Comment(_)
            | Source::If(_)
            | Source::Branch(_)
            | Source::For(_)
            | Source::Slot(_) => {
                return Err(AdmissionFailure::Invalid(
                    "component selector is not an attribute or value binding",
                ));
            }
        };
        Ok(cstr!("_resolveDynamicComponent({target})"))
    }
}
