//! Synthesized static-owner facts in the existing canonical decision walk.
//!
//! The optional L3-2 producer preserves the current L2 lattice, including
//! namespace and slot-carrier rules. It neither invokes that producer nor
//! reparses expressions; the common retained-expression classifier stays L2.

#[cfg(feature = "static-hoist-decisions")]
use vize_l2::op::{Namespace, Op};

use super::StaticLevel;

mod props;
mod surface;
pub(super) use surface::{ComponentState, ElementState, SlotState, children_namespace};
#[cfg(feature = "template-queries")]
pub(super) mod remarks;

/// Position-independent candidates; L4 still assigns names and cache slots.
///
/// Both can hold. A static subtree at a root or a control boundary can need
/// props-only hoisting after the compilation's placement policy is applied.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HoistEligibility {
    None,
    Props,
    Subtree,
    SubtreeAndProps,
}

impl HoistEligibility {
    #[cfg(feature = "static-hoist-decisions")]
    #[must_use]
    pub const fn subtree(self) -> bool {
        matches!(self, Self::Subtree | Self::SubtreeAndProps)
    }

    #[must_use]
    #[inline]
    pub const fn props(self) -> bool {
        matches!(self, Self::Props | Self::SubtreeAndProps)
    }
}

/// Shared static facts for an element or component, keyed by its L2 NodeId.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct StaticOwner {
    pub static_level: StaticLevel,
    pub hoist: HoistEligibility,
    pub nested_static: bool,
    pub native_descendants: bool,
    pub foreign: bool,
}

// The shared column retains the current L2 lattice's five-byte owner payload.
const _: () = assert!(core::mem::size_of::<StaticOwner>() == 5);

#[derive(Clone, Copy)]
#[cfg(feature = "static-hoist-decisions")]
enum Kind {
    Element(ElementState),
    Component(ComponentState),
    Text,
    Interpolation,
    Comment,
    Slot(SlotState),
    Dynamic,
}

#[cfg(feature = "static-hoist-decisions")]
pub(super) struct State {
    kind: Kind,
    pub(super) children_namespace: Namespace,
    children: Summary,
}

pub(super) struct Contribution {
    level: StaticLevel,
    nested: bool,
    native: bool,
}

pub(super) struct Summary {
    level: StaticLevel,
    nested: bool,
    native: bool,
    nonempty: bool,
}

#[cfg(feature = "static-hoist-decisions")]
impl State {
    #[inline]
    pub(super) fn enter(op: &Op<'_>, inherited: Namespace) -> Self {
        let (kind, children_namespace) = match op {
            Op::Element(element) => (
                Kind::Element(ElementState::new(element)),
                children_namespace(element.namespace, element.tag),
            ),
            Op::Component(component) => (
                Kind::Component(ComponentState::new(component, inherited)),
                inherited,
            ),
            Op::Slot(slot) => (Kind::Slot(SlotState::new(slot)), inherited),
            Op::Text(_) => (Kind::Text, inherited),
            Op::Interpolation(_) => (Kind::Interpolation, inherited),
            Op::Comment(_) => (Kind::Comment, inherited),
            Op::ChildValue(_) | Op::If(_) | Op::And(_) | Op::For(_) | Op::OriginalFor(_) => {
                (Kind::Dynamic, inherited)
            }
        };
        Self {
            kind,
            children_namespace,
            children: Summary::empty(),
        }
    }

    #[cfg(feature = "static-hoist-decisions")]
    #[inline]
    pub(super) fn absorb(&mut self, child: Contribution) {
        self.children.level = match (self.children.level, child.level) {
            (StaticLevel::Dynamic, _) | (_, StaticLevel::Dynamic) => StaticLevel::Dynamic,
            (StaticLevel::DynamicText, _) | (_, StaticLevel::DynamicText) => {
                StaticLevel::DynamicText
            }
            (StaticLevel::Static, StaticLevel::Static) => StaticLevel::Static,
        };
        self.children.nested &= child.nested;
        self.children.native &= child.native;
        self.children.nonempty = true;
    }

    #[inline]
    pub(super) fn finish(self) -> (Option<StaticOwner>, Contribution) {
        match self.kind {
            Kind::Element(state) => {
                let (owner, contribution) = state.finish(self.children);
                (Some(owner), contribution)
            }
            Kind::Component(state) => {
                let (owner, contribution) = state.finish(self.children);
                (Some(owner), contribution)
            }
            Kind::Text => (None, Contribution::text()),
            Kind::Interpolation => (None, Contribution::interpolation()),
            Kind::Comment => (None, Contribution::comment()),
            Kind::Slot(state) => (None, state.finish()),
            Kind::Dynamic => (None, Contribution::dynamic()),
        }
    }
}

impl Contribution {
    #[inline]
    pub(super) const fn text() -> Self {
        Self {
            level: StaticLevel::Static,
            nested: true,
            native: true,
        }
    }
    #[inline]
    pub(super) const fn interpolation() -> Self {
        Self {
            level: StaticLevel::DynamicText,
            nested: true,
            native: true,
        }
    }
    #[inline]
    pub(super) const fn comment() -> Self {
        Self {
            level: StaticLevel::Dynamic,
            nested: false,
            native: true,
        }
    }
    #[inline]
    pub(super) const fn dynamic() -> Self {
        Self {
            level: StaticLevel::Dynamic,
            nested: false,
            native: false,
        }
    }
}

impl Summary {
    #[inline]
    pub(super) fn empty() -> Self {
        Self {
            level: StaticLevel::Static,
            nested: true,
            native: true,
            nonempty: false,
        }
    }

    #[cfg(feature = "template-queries")]
    #[inline]
    pub(super) fn absorb(&mut self, child: Contribution) {
        self.level = match (self.level, child.level) {
            (StaticLevel::Dynamic, _) | (_, StaticLevel::Dynamic) => StaticLevel::Dynamic,
            (StaticLevel::DynamicText, _) | (_, StaticLevel::DynamicText) => {
                StaticLevel::DynamicText
            }
            (StaticLevel::Static, StaticLevel::Static) => StaticLevel::Static,
        };
        self.nested &= child.nested;
        self.native &= child.native;
        self.nonempty = true;
    }
}

/// Remark-only blockers, separate from the facts consumed by the decision walk.
#[cfg(feature = "template-queries")]
pub(super) struct Blockers {
    first_dynamic: Option<&'static str>,
    first_dynamic_text: Option<&'static str>,
}

#[cfg(feature = "template-queries")]
impl Blockers {
    pub(super) fn empty() -> Self {
        Self {
            first_dynamic: None,
            first_dynamic_text: None,
        }
    }

    pub(super) fn note(&mut self, contribution: &Contribution, mnemonic: &'static str) {
        match contribution.level {
            StaticLevel::Static => {}
            StaticLevel::DynamicText => {
                self.first_dynamic_text.get_or_insert(mnemonic);
            }
            StaticLevel::Dynamic => {
                self.first_dynamic.get_or_insert(mnemonic);
            }
        }
    }
}
