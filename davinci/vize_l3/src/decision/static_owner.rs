//! Synthesized static-owner facts in the existing canonical decision walk.
//!
//! The optional L3-2 producer preserves the current L2 lattice, including
//! namespace and slot-carrier rules. It neither invokes that producer nor
//! reparses expressions; the common retained-expression classifier stays L2.

use vize_l2::op::{BindingOp, Namespace, Op};

use super::StaticLevel;

mod props;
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
enum Kind {
    Element {
        props_static: bool,
        has_props: bool,
        blocked: bool,
        slot_carrier: bool,
    },
    Component {
        props_static: bool,
        has_props: bool,
    },
    Text,
    Interpolation,
    Comment,
    Slot {
        props_static: bool,
    },
    Dynamic,
}

pub(super) struct State {
    kind: Kind,
    namespace: Namespace,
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

impl State {
    pub(super) fn enter(op: &Op<'_>, inherited: Namespace) -> Self {
        let (kind, namespace, children_namespace) = match op {
            Op::Element(element) => (
                Kind::Element {
                    props_static: props::all(&element.attributes, &element.bindings),
                    has_props: !element.attributes.is_empty() || !element.bindings.is_empty(),
                    blocked: element.tag == "svg" && !element.bindings.is_empty(),
                    slot_carrier: element
                        .bindings
                        .iter()
                        .any(|binding| matches!(binding, BindingOp::SlotContent(_))),
                },
                element.namespace,
                match (element.namespace, element.tag) {
                    (Namespace::Svg, "foreignObject" | "desc" | "title")
                    | (Namespace::MathMl, "mi" | "mo" | "mn" | "ms" | "mtext") => Namespace::Html,
                    (namespace, _) => namespace,
                },
            ),
            Op::Component(component) => (
                Kind::Component {
                    props_static: props::all(&component.attributes, &component.bindings),
                    has_props: !component.attributes.is_empty() || !component.bindings.is_empty(),
                },
                inherited,
                inherited,
            ),
            Op::Slot(slot) => (
                Kind::Slot {
                    props_static: props::slot(slot),
                },
                inherited,
                inherited,
            ),
            Op::Text(_) => (Kind::Text, inherited, inherited),
            Op::Interpolation(_) => (Kind::Interpolation, inherited, inherited),
            Op::Comment(_) => (Kind::Comment, inherited, inherited),
            Op::ChildValue(_) | Op::If(_) | Op::And(_) | Op::For(_) | Op::OriginalFor(_) => {
                (Kind::Dynamic, inherited, inherited)
            }
        };
        Self {
            kind,
            namespace,
            children_namespace,
            children: Summary {
                level: StaticLevel::Static,
                nested: true,
                native: true,
                nonempty: false,
            },
        }
    }

    #[cfg(feature = "static-hoist-decisions")]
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

    #[cfg(feature = "template-queries")]
    pub(super) fn children(&mut self, children: Summary) {
        self.children = children;
    }

    pub(super) fn finish(self) -> (Option<StaticOwner>, Contribution) {
        let nested_static = self.children.nonempty && self.children.nested;
        let owner = |static_level, props| StaticOwner {
            static_level,
            hoist: match (static_level == StaticLevel::Static, props) {
                (false, false) => HoistEligibility::None,
                (false, true) => HoistEligibility::Props,
                (true, false) => HoistEligibility::Subtree,
                (true, true) => HoistEligibility::SubtreeAndProps,
            },
            nested_static,
            native_descendants: self.children.native,
            foreign: self.namespace != Namespace::Html,
        };
        let contribution = |level, nested, native| Contribution {
            level,
            nested,
            native,
        };
        match self.kind {
            Kind::Element {
                props_static,
                has_props,
                blocked,
                slot_carrier,
            } => {
                let level = if blocked || !props_static {
                    StaticLevel::Dynamic
                } else {
                    self.children.level
                };
                (
                    Some(owner(level, props_static && has_props)),
                    contribution(
                        if level == StaticLevel::Static {
                            StaticLevel::Static
                        } else {
                            StaticLevel::Dynamic
                        },
                        !slot_carrier && props_static && (!self.children.nonempty || nested_static),
                        !slot_carrier && self.children.native,
                    ),
                )
            }
            Kind::Component {
                props_static,
                has_props,
            } => (
                Some(owner(StaticLevel::Dynamic, props_static && has_props)),
                contribution(StaticLevel::Dynamic, false, false),
            ),
            Kind::Text => (None, contribution(StaticLevel::Static, true, true)),
            Kind::Interpolation => (None, contribution(StaticLevel::DynamicText, true, true)),
            Kind::Comment => (None, contribution(StaticLevel::Dynamic, false, true)),
            Kind::Slot { props_static } => (
                None,
                contribution(StaticLevel::Dynamic, props_static, false),
            ),
            Kind::Dynamic => (None, contribution(StaticLevel::Dynamic, false, false)),
        }
    }
}

#[cfg(feature = "template-queries")]
impl Summary {
    pub(super) fn empty() -> Self {
        Self {
            level: StaticLevel::Static,
            nested: true,
            native: true,
            nonempty: false,
        }
    }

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
