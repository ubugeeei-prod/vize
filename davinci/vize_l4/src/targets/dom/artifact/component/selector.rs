//! Current-data selector exclusion; this confers no source or cooked-text authority.
use vize_l2::op::{
    Attribute, BindOp, BindingOp, ComponentCallee, ComponentOp, FrameworkSelectorKind,
};

use super::super::{EmitError, UnsupportedReason};

#[derive(Clone, Copy, Default)]
pub(in crate::targets::dom::artifact) enum PropFilter<'a> {
    #[default]
    None,
    Attribute(&'a Attribute<'a>),
    Binding(&'a BindingOp<'a>),
}

impl<'a> PropFilter<'a> {
    pub(in crate::targets::dom::artifact) fn component(
        component: &'a ComponentOp<'a>,
    ) -> Result<Self, EmitError> {
        let selected = match &component.callee {
            ComponentCallee::Asset(_)
            | ComponentCallee::DirectValue(_, _)
            | ComponentCallee::ResolvedAssetSlots(_)
            | ComponentCallee::ResolvedAssetArray(_)
            | ComponentCallee::RuntimeValue(_, _) => {
                return Ok(Self::None);
            }
            ComponentCallee::FrameworkSelection(selected) => selected,
        };
        let invalid =
            || EmitError::unsupported_at(UnsupportedReason::UnsupportedBindingKind, component.span);
        match selected.kind() {
            FrameworkSelectorKind::Attribute => component
                .callee_attribute()
                .map_err(|_| invalid())?
                .map(Self::Attribute)
                .ok_or_else(invalid),
            FrameworkSelectorKind::Binding => component
                .callee_binding()
                .map_err(|_| invalid())?
                .map(Self::Binding)
                .ok_or_else(invalid),
        }
    }

    pub(in crate::targets::dom::artifact) fn excludes_attribute(
        self,
        actual: &Attribute<'_>,
    ) -> bool {
        matches!(self, Self::Attribute(selected) if core::ptr::eq(selected, actual))
    }

    pub(in crate::targets::dom::artifact) fn excludes_binding(
        self,
        actual: &BindingOp<'_>,
    ) -> bool {
        matches!(self, Self::Binding(selected) if core::ptr::eq(selected, actual))
    }

    pub(in crate::targets::dom::artifact) fn excludes_bind(self, actual: &BindOp<'_>) -> bool {
        matches!(self, Self::Binding(BindingOp::Bind(selected)) if core::ptr::eq(&**selected, actual))
    }

    pub(in crate::targets::dom::artifact) fn selected(self) -> bool {
        !matches!(self, Self::None)
    }
}
