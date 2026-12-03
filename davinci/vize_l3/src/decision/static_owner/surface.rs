//! Typed entries share the classifier between native scheduling and grouped queries.
use super::{Contribution, HoistEligibility, StaticLevel, StaticOwner, Summary, props};
use vize_l2::op::{BindingOp, ComponentOp, ElementOp, Namespace, SlotOp};

#[derive(Clone, Copy)]
pub(in crate::decision) struct ElementState {
    namespace: Namespace,
    props_static: bool,
    has_props: bool,
    blocked: bool,
    slot_carrier: bool,
}

impl ElementState {
    #[inline]
    pub(in crate::decision) fn new(element: &ElementOp<'_>) -> Self {
        Self {
            namespace: element.namespace,
            props_static: props::all(&element.attributes, &element.bindings),
            has_props: !element.attributes.is_empty() || !element.bindings.is_empty(),
            blocked: element.tag == "svg" && !element.bindings.is_empty(),
            slot_carrier: element
                .bindings
                .iter()
                .any(|binding| matches!(binding, BindingOp::SlotContent(_))),
        }
    }

    #[inline]
    pub(in crate::decision) fn finish(self, children: Summary) -> (StaticOwner, Contribution) {
        let nested_static = children.nonempty && children.nested;
        let level = if self.blocked || !self.props_static {
            StaticLevel::Dynamic
        } else {
            children.level
        };
        (
            owner(
                level,
                self.props_static && self.has_props,
                self.namespace,
                &children,
            ),
            Contribution {
                level: if level == StaticLevel::Static {
                    StaticLevel::Static
                } else {
                    StaticLevel::Dynamic
                },
                nested: !self.slot_carrier
                    && self.props_static
                    && (!children.nonempty || nested_static),
                native: !self.slot_carrier && children.native,
            },
        )
    }
}

#[derive(Clone, Copy)]
pub(in crate::decision) struct ComponentState {
    namespace: Namespace,
    props_static: bool,
    has_props: bool,
}

impl ComponentState {
    #[inline]
    pub(in crate::decision) fn new(component: &ComponentOp<'_>, namespace: Namespace) -> Self {
        Self {
            namespace,
            props_static: props::all(&component.attributes, &component.bindings),
            has_props: !component.attributes.is_empty() || !component.bindings.is_empty(),
        }
    }

    #[inline]
    pub(in crate::decision) fn finish(self, children: Summary) -> (StaticOwner, Contribution) {
        (
            owner(
                StaticLevel::Dynamic,
                self.props_static && self.has_props,
                self.namespace,
                &children,
            ),
            Contribution::dynamic(),
        )
    }
}

#[derive(Clone, Copy)]
pub(in crate::decision) struct SlotState {
    props_static: bool,
}

impl SlotState {
    #[inline]
    pub(in crate::decision) fn new(slot: &SlotOp<'_>) -> Self {
        Self {
            props_static: props::slot(slot),
        }
    }

    #[inline]
    pub(in crate::decision) fn finish(self) -> Contribution {
        Contribution {
            level: StaticLevel::Dynamic,
            nested: self.props_static,
            native: false,
        }
    }
}

#[inline]
pub(in crate::decision) fn children_namespace(namespace: Namespace, tag: &str) -> Namespace {
    match (namespace, tag) {
        (Namespace::Svg, "foreignObject" | "desc" | "title")
        | (Namespace::MathMl, "mi" | "mo" | "mn" | "ms" | "mtext") => Namespace::Html,
        (namespace, _) => namespace,
    }
}

#[inline]
fn owner(level: StaticLevel, props: bool, namespace: Namespace, children: &Summary) -> StaticOwner {
    StaticOwner {
        static_level: level,
        hoist: match (level == StaticLevel::Static, props) {
            (false, false) => HoistEligibility::None,
            (false, true) => HoistEligibility::Props,
            (true, false) => HoistEligibility::Subtree,
            (true, true) => HoistEligibility::SubtreeAndProps,
        },
        nested_static: children.nonempty && children.nested,
        native_descendants: children.native,
        foreign: namespace != Namespace::Html,
    }
}
