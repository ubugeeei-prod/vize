//! Borrowed views of explicit callee roles in the current immutable IR.
//!
//! These views validate only the designated current slot. They grant no
//! original-source, original-close, native-admission or cooked-text authority.

use super::{L2Template, L2TemplateParts};
use crate::op::{
    Attribute, BindOp, BindingOp, CalleeValue, ComponentCallee, ComponentOp, FrameworkSelectorKind,
    InvalidCallee, Op, Region,
};

/// An immutable view, including for ordinary mutable-Parts compatibility IR.
/// Mutation changes that IR; borrowing it again does not certify its origin.
#[derive(Clone, Copy)]
pub struct CalleeRoot<'s, 'a> {
    root: &'s L2TemplateParts<'a>,
}
#[derive(Clone, Copy)]
pub struct CalleeRegion<'s, 'a> {
    root: &'s L2TemplateParts<'a>,
    region: &'s Region<'a>,
}
#[derive(Clone, Copy)]
pub struct CalleeOp<'s, 'a> {
    root: &'s L2TemplateParts<'a>,
    op: &'s Op<'a>,
}
#[derive(Clone, Copy)]
pub struct ComponentCalleeRef<'s, 'a> {
    root: &'s L2TemplateParts<'a>,
    owner: &'s ComponentOp<'a>,
}
#[derive(Clone, Copy)]
pub struct CalleeAttribute<'s, 'a> {
    component: ComponentCalleeRef<'s, 'a>,
    attribute: &'s Attribute<'a>,
}
#[derive(Clone, Copy)]
pub struct CalleeBinding<'s, 'a> {
    component: ComponentCalleeRef<'s, 'a>,
    binding: &'s BindingOp<'a>,
}

impl<'a> L2Template<'a> {
    pub fn callee_root(&self) -> CalleeRoot<'_, 'a> {
        CalleeRoot::borrow(&self.parts)
    }
}
impl<'s, 'a> CalleeRoot<'s, 'a> {
    /// Borrow the current tree without a membership walk or validation pass.
    /// Selection access checks its actual current owner in constant time.
    pub fn borrow(parts: &'s L2TemplateParts<'a>) -> Self {
        Self { root: parts }
    }
    pub fn root(self) -> CalleeRegion<'s, 'a> {
        CalleeRegion {
            root: self.root,
            region: &self.root.root,
        }
    }
}
impl<'s, 'a> CalleeRegion<'s, 'a> {
    pub fn ops(self) -> impl ExactSizeIterator<Item = CalleeOp<'s, 'a>> {
        self.region.ops.iter().map(move |op| CalleeOp {
            root: self.root,
            op,
        })
    }
}
impl<'s, 'a> CalleeOp<'s, 'a> {
    pub fn op(self) -> &'s Op<'a> {
        self.op
    }
    pub fn component(self) -> Option<ComponentCalleeRef<'s, 'a>> {
        match self.op {
            Op::Component(owner) => Some(ComponentCalleeRef {
                root: self.root,
                owner,
            }),
            Op::Element(_)
            | Op::Text(_)
            | Op::Interpolation(_)
            | Op::ChildValue(_)
            | Op::SlotProbeLate(_)
            | Op::SlotProbeOnce(_)
            | Op::Comment(_)
            | Op::If(_)
            | Op::And(_)
            | Op::RenderExpr(_)
            | Op::RenderSlotProbeOnce(_)
            | Op::DefaultSlotValue(_)
            | Op::SlotObjectProperties(_)
            | Op::For(_)
            | Op::OriginalFor(_)
            | Op::Slot(_) => None,
        }
    }
    pub fn for_each_region(self, visit: &mut impl FnMut(CalleeRegion<'s, 'a>)) {
        let mut region = |region| {
            visit(CalleeRegion {
                root: self.root,
                region,
            })
        };
        match self.op {
            Op::Element(it) => region(&it.children),
            Op::Component(it) => region(&it.children),
            Op::If(it) => {
                for branch in &it.branches {
                    region(&branch.region);
                }
            }
            Op::And(it) => region(&it.region),
            Op::RenderExpr(it)
            | Op::RenderSlotProbeOnce(it)
            | Op::DefaultSlotValue(it)
            | Op::SlotObjectProperties(it) => {
                for part in &it.regions {
                    region(&part.region);
                }
            }
            Op::For(it) => {
                region(&it.region);
                if let Some(empty) = it.empty_region() {
                    region(empty);
                }
            }
            Op::OriginalFor(it) => region(&it.region),
            Op::Slot(it) => region(&it.fallback),
            Op::Text(_)
            | Op::Interpolation(_)
            | Op::ChildValue(_)
            | Op::SlotProbeLate(_)
            | Op::SlotProbeOnce(_)
            | Op::Comment(_) => {}
        }
    }
}
impl<'s, 'a> ComponentCalleeRef<'s, 'a> {
    pub fn owner(self) -> &'s ComponentOp<'a> {
        self.owner
    }
    pub fn callee(self) -> &'s ComponentCallee<'a> {
        &self.owner.callee
    }
    pub fn same_owner(self, other: Self) -> bool {
        core::ptr::eq(self.root, other.root) && core::ptr::eq(self.owner, other.owner)
    }
    pub fn direct_value(self) -> Option<&'s CalleeValue<'a>> {
        self.owner.callee.direct_value()
    }
    pub fn attribute(self) -> Result<Option<CalleeAttribute<'s, 'a>>, InvalidCallee> {
        let ComponentCallee::FrameworkSelection(selection) = &self.owner.callee else {
            return Ok(None);
        };
        selection.validate(&self.owner.attributes, &self.owner.bindings)?;
        if selection.kind() != FrameworkSelectorKind::Attribute {
            return Ok(None);
        }
        Ok(self
            .owner
            .attributes
            .get(selection.index())
            .map(|attribute| CalleeAttribute {
                component: self,
                attribute,
            }))
    }
    pub fn binding(self) -> Result<Option<CalleeBinding<'s, 'a>>, InvalidCallee> {
        let ComponentCallee::FrameworkSelection(selection) = &self.owner.callee else {
            return Ok(None);
        };
        selection.validate(&self.owner.attributes, &self.owner.bindings)?;
        if selection.kind() != FrameworkSelectorKind::Binding {
            return Ok(None);
        }
        Ok(self
            .owner
            .bindings
            .get(selection.index())
            .map(|binding| CalleeBinding {
                component: self,
                binding,
            }))
    }
}
impl<'s, 'a> CalleeAttribute<'s, 'a> {
    pub fn owner(self) -> ComponentCalleeRef<'s, 'a> {
        self.component
    }
    pub fn attribute(self) -> &'s Attribute<'a> {
        self.attribute
    }
    pub fn matches_attribute(self, actual: &Attribute<'_>) -> bool {
        core::ptr::eq(self.attribute, actual)
    }
}
impl<'s, 'a> CalleeBinding<'s, 'a> {
    pub fn owner(self) -> ComponentCalleeRef<'s, 'a> {
        self.component
    }
    pub fn binding(self) -> &'s BindingOp<'a> {
        self.binding
    }
    pub fn matches_binding(self, actual: &BindingOp<'_>) -> bool {
        core::ptr::eq(self.binding, actual)
    }
    pub fn value_binding(self) -> Option<&'s BindOp<'a>> {
        match self.binding {
            BindingOp::Bind(bind) => Some(bind),
            BindingOp::On(_)
            | BindingOp::Model(_)
            | BindingOp::SlotContent(_)
            | BindingOp::SlotsObject(_)
            | BindingOp::VueDirective(_)
            | BindingOp::VueCssBind(_)
            | BindingOp::VueSync(_)
            | BindingOp::VueSlotScope(_)
            | BindingOp::VueOnce(_)
            | BindingOp::VueMemo(_)
            | BindingOp::VueShow(_)
            | BindingOp::VueHtml(_)
            | BindingOp::VueText(_)
            | BindingOp::VueCloak(_) => None,
        }
    }
}
