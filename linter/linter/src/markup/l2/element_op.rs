//! The element-shaped ops of an L2 region, read through one type.

use vize_ir_l2::op::{Attribute, BindingOp, ComponentOp, ElementOp, Op, SlotOp};

use super::L2Markup;

/// The element-shaped L2 ops the facade presents as a [`crate::markup::MarkupElement`].
#[derive(Clone, Copy)]
pub(in crate::markup) enum L2ElementOp<'a> {
    Element(&'a ElementOp<'a>),
    Component(&'a ComponentOp<'a>),
    Slot(&'a SlotOp<'a>),
}

impl<'a> L2ElementOp<'a> {
    pub(in crate::markup) fn from_op(op: &'a Op<'a>) -> Option<Self> {
        match op {
            Op::Element(element) => Some(Self::Element(element)),
            Op::Component(component) => Some(Self::Component(component)),
            Op::Slot(slot) => Some(Self::Slot(slot)),
            Op::Text(_)
            | Op::Interpolation(_)
            | Op::ChildValue(_)
            | Op::Comment(_)
            | Op::If(_)
            | Op::And(_)
            | Op::For(_)
            | Op::OriginalFor(_) => None,
        }
    }

    pub(in crate::markup) fn tag(self) -> &'a str {
        match self {
            Self::Element(element) => element.tag,
            Self::Component(component) => component.name,
            Self::Slot(_) => "slot",
        }
    }

    pub(in crate::markup) fn span(self) -> vize_shared_lib::Span {
        match self {
            Self::Element(element) => element.span,
            Self::Component(component) => component.span,
            Self::Slot(slot) => slot.span,
        }
    }

    pub(in crate::markup) fn attributes(self) -> &'a [Attribute<'a>] {
        match self {
            Self::Element(element) => &element.attributes,
            Self::Component(component) => &component.attributes,
            Self::Slot(slot) => &slot.attributes,
        }
    }

    pub(in crate::markup) fn bindings(self) -> &'a [BindingOp<'a>] {
        match self {
            Self::Element(element) => &element.bindings,
            Self::Component(component) => &component.bindings,
            Self::Slot(slot) => &slot.bindings,
        }
    }

    pub(in crate::markup) fn children(self) -> &'a [Op<'a>] {
        match self {
            Self::Element(element) => &element.children.ops,
            Self::Component(component) => &component.children.ops,
            Self::Slot(slot) => &slot.fallback.ops,
        }
    }

    /// Whether the op is an owner the lowering synthesized rather than one the
    /// author wrote: the implicit `tbody` / `tr` table owners HTML tree
    /// construction inserts (the Relief parse inserts them too). In a
    /// template an authored tag is always a slice of the lowered source; a
    /// synthesized one is a static literal. (JSX projections synthesize
    /// nothing.)
    pub(in crate::markup) fn is_synthesized(self, doc: &L2Markup<'_>) -> bool {
        let Self::Element(element) = self else {
            return false;
        };
        if !doc.is_template() {
            return false;
        }
        let tag = element.tag.as_ptr() as usize;
        let source = doc.source;
        let start = source.as_ptr() as usize;
        tag < start || tag > start + source.len()
    }
}
