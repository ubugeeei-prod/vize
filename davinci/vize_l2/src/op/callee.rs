//! Explicit component call policy and the one owned direct-value attachment.

use super::{Attribute, BindingOp, ComponentOp};
use crate::expr::ExprRef;
use vize_l0::{Box, Span};

/// A component callee is finalized before analysis; props never imply its role.
#[derive(Debug)]
pub enum ComponentCallee<'a> {
    /// Resolve an authored framework asset name.
    Asset(&'a str),
    /// Evaluate this attachment once before props and pass its value directly.
    DirectValue(Box<'a, CalleeValue<'a>>, ComponentChildren),
    /// Framework selection reads only the exact designated existing slot.
    FrameworkSelection(FrameworkSelection),
    /// Resolve this asset with an explicit slot-child construction policy.
    ResolvedAssetSlots(&'a str),
    /// Resolve this asset with an explicit array-child construction policy.
    ResolvedAssetArray(&'a str),
    /// Use this neutral framework runtime value, without an expression attachment.
    RuntimeValue(ComponentRuntimeValue, ComponentChildren),
}

/// A neutral framework value selected before L2 analysis or emission.
/// This tag grants no source, cooked-text or native-admission authority.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ComponentRuntimeValue {
    Fragment,
}

/// The authored call's component-child construction policy.
/// This ordinary use policy grants no source or native-admission authority.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ComponentChildren {
    Slots,
    Array,
}

/// Nonzero arena allocation identifying one direct callee attachment.
/// On 64-bit targets this is 24 bytes allocated only for a direct value.
#[derive(Debug)]
pub struct CalleeValue<'a> {
    /// The single retained operand, evaluated before authored props.
    pub expression: ExprRef<'a>,
    /// Authored callee range, replacing the former synthetic binding range.
    pub span: Span,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FrameworkSelectorKind {
    Attribute,
    Binding,
}

/// Frozen raw-transport spelling, independent of semantic callee policy.
/// Former framework-selection producers used exactly these two names.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ComponentTransportSpelling {
    Lowercase,
    Capitalized,
}

impl ComponentTransportSpelling {
    pub const fn name(self) -> &'static str {
        match self {
            Self::Lowercase => "component",
            Self::Capitalized => "Component",
        }
    }
}

/// An explicit selector location, checked against its final actual owner.
/// This transport value alone confers no rooted attachment or text authority.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FrameworkSelection {
    kind: FrameworkSelectorKind,
    spelling: ComponentTransportSpelling,
    index: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InvalidCallee {
    MissingAttribute,
    MissingBinding,
    NotValueBinding,
}

impl FrameworkSelection {
    pub fn attribute(attributes: &[Attribute<'_>], index: usize) -> Result<Self, InvalidCallee> {
        attributes
            .get(index)
            .ok_or(InvalidCallee::MissingAttribute)?;
        Ok(Self {
            kind: FrameworkSelectorKind::Attribute,
            spelling: ComponentTransportSpelling::Lowercase,
            index,
        })
    }

    pub fn binding(bindings: &[BindingOp<'_>], index: usize) -> Result<Self, InvalidCallee> {
        let selected = Self {
            kind: FrameworkSelectorKind::Binding,
            spelling: ComponentTransportSpelling::Lowercase,
            index,
        };
        selected.validate(&[], bindings)?;
        Ok(selected)
    }

    pub(crate) const fn pending_binding(index: usize) -> Self {
        Self {
            kind: FrameworkSelectorKind::Binding,
            spelling: ComponentTransportSpelling::Lowercase,
            index,
        }
    }

    pub const fn kind(self) -> FrameworkSelectorKind {
        self.kind
    }
    pub const fn index(self) -> usize {
        self.index
    }

    /// Carry the prior wire spelling; consumers must not infer policy from it.
    pub const fn with_transport_spelling(mut self, spelling: ComponentTransportSpelling) -> Self {
        self.spelling = spelling;
        self
    }

    pub const fn transport_spelling(self) -> ComponentTransportSpelling {
        self.spelling
    }

    pub fn validate(
        self,
        attributes: &[Attribute<'_>],
        bindings: &[BindingOp<'_>],
    ) -> Result<(), InvalidCallee> {
        match self.kind {
            FrameworkSelectorKind::Attribute => attributes
                .get(self.index)
                .map(|_| ())
                .ok_or(InvalidCallee::MissingAttribute),
            FrameworkSelectorKind::Binding => match bindings.get(self.index) {
                Some(BindingOp::Bind(bind))
                    if bind.value.is_some()
                        && matches!(bind.name, Some(super::DynamicName::Static(_))) =>
                {
                    Ok(())
                }
                // The public compatibility IR also retains mandatory sugar.
                // This grants only the current operand; canonical consumers
                // require the actual rewritten Bind after legalization.
                Some(BindingOp::VueSync(sync)) if sync.name == "is" => Ok(()),
                Some(_) => Err(InvalidCallee::NotValueBinding),
                None => Err(InvalidCallee::MissingBinding),
            },
        }
    }
}

impl<'a> ComponentCallee<'a> {
    /// One-way historical transport/rule-view spelling, never call policy.
    /// Direct operands project to the former synthetic `component :is` shape;
    /// the explicit runtime Fragment projects canonically to `Fragment`.
    pub const fn legacy_transport_name(&self) -> &'a str {
        match self {
            Self::Asset(name) | Self::ResolvedAssetSlots(name) | Self::ResolvedAssetArray(name) => {
                name
            }
            Self::DirectValue(_, _) => "component",
            Self::FrameworkSelection(selection) => selection.transport_spelling().name(),
            Self::RuntimeValue(ComponentRuntimeValue::Fragment, _) => "Fragment",
        }
    }

    pub fn direct_value(&self) -> Option<&CalleeValue<'a>> {
        match self {
            Self::DirectValue(value, _) => Some(value),
            Self::Asset(_)
            | Self::FrameworkSelection(_)
            | Self::ResolvedAssetSlots(_)
            | Self::ResolvedAssetArray(_)
            | Self::RuntimeValue(_, _) => None,
        }
    }

    pub const fn attached_count(&self) -> usize {
        match self {
            Self::DirectValue(_, _) => 1,
            Self::Asset(_)
            | Self::FrameworkSelection(_)
            | Self::ResolvedAssetSlots(_)
            | Self::ResolvedAssetArray(_)
            | Self::RuntimeValue(_, _) => 0,
        }
    }

    /// The current asset name, without any source or import-resolution authority.
    pub fn asset_name(&self) -> Option<&'a str> {
        match self {
            Self::Asset(name) | Self::ResolvedAssetSlots(name) | Self::ResolvedAssetArray(name) => {
                Some(name)
            }
            Self::DirectValue(_, _) | Self::FrameworkSelection(_) | Self::RuntimeValue(_, _) => {
                None
            }
        }
    }

    /// The explicit direct-value policy; assets/selectors retain their own
    /// existing framework meaning rather than acquiring an invented default.
    pub const fn direct_children_policy(&self) -> Option<ComponentChildren> {
        match self {
            Self::DirectValue(_, policy) => Some(*policy),
            Self::Asset(_)
            | Self::FrameworkSelection(_)
            | Self::ResolvedAssetSlots(_)
            | Self::ResolvedAssetArray(_)
            | Self::RuntimeValue(_, _) => None,
        }
    }

    /// Explicit child construction policy. Legacy assets and framework
    /// selectors retain their existing meaning without an invented default.
    pub const fn children_policy(&self) -> Option<ComponentChildren> {
        match self {
            Self::DirectValue(_, children) | Self::RuntimeValue(_, children) => Some(*children),
            Self::ResolvedAssetSlots(_) => Some(ComponentChildren::Slots),
            Self::ResolvedAssetArray(_) => Some(ComponentChildren::Array),
            Self::Asset(_) | Self::FrameworkSelection(_) => None,
        }
    }

    pub const fn runtime_value(&self) -> Option<ComponentRuntimeValue> {
        match self {
            Self::RuntimeValue(value, _) => Some(*value),
            Self::Asset(_)
            | Self::DirectValue(_, _)
            | Self::FrameworkSelection(_)
            | Self::ResolvedAssetSlots(_)
            | Self::ResolvedAssetArray(_) => None,
        }
    }
}

impl<'a> ComponentOp<'a> {
    /// The designated current attribute, without any source-origin authority.
    pub fn callee_attribute(&self) -> Result<Option<&Attribute<'a>>, InvalidCallee> {
        let ComponentCallee::FrameworkSelection(selection) = &self.callee else {
            return Ok(None);
        };
        selection.validate(&self.attributes, &self.bindings)?;
        match selection.kind() {
            FrameworkSelectorKind::Attribute => Ok(self.attributes.get(selection.index())),
            FrameworkSelectorKind::Binding => Ok(None),
        }
    }

    /// The designated current static-name value binding, independently of its spelling.
    pub fn callee_binding(&self) -> Result<Option<&BindingOp<'a>>, InvalidCallee> {
        let ComponentCallee::FrameworkSelection(selection) = &self.callee else {
            return Ok(None);
        };
        selection.validate(&self.attributes, &self.bindings)?;
        match selection.kind() {
            FrameworkSelectorKind::Attribute => Ok(None),
            FrameworkSelectorKind::Binding => Ok(self.bindings.get(selection.index())),
        }
    }
}

#[cfg(target_pointer_width = "64")]
const _: () = assert!(core::mem::size_of::<ComponentCallee<'_>>() == 24);
#[cfg(target_pointer_width = "64")]
const _: () = assert!(core::mem::size_of::<FrameworkSelection>() == 16);
#[cfg(target_pointer_width = "64")]
const _: () = assert!(core::mem::size_of::<CalleeValue<'_>>() == 24);
const _: () = {
    assert!(!core::mem::needs_drop::<ComponentCallee<'_>>());
    assert!(!core::mem::needs_drop::<CalleeValue<'_>>());
};
