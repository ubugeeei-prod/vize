//! [`MarkupElement`]: one element / component / fragment / template / slot.

use super::l2::binding::{L2Item, arena_items};
use super::l2::{L2ElementOp, L2Markup};
use super::node::MarkupNode;
use super::{MarkupElementKind, relief_scopes};
use crate::ir::ByteRange;
use std::marker::PhantomData;
use vize_relief::{ElementNode, ElementType};

mod opening;
pub(super) mod queries;
mod rendered;

use queries::{is_component_tag, l2_template_is_special};

#[derive(Clone, Copy)]
pub(super) enum MarkupElementInner<'a> {
    Relief(&'a ElementNode<'a>),
    /// Source-shaped L1 view used by authored-tree consumers. This is not an
    /// unwrapped L2 template carrier: its kind follows the actual tag/attrs.
    Authored {
        element: &'a vize_l1::markup::Element<'a>,
        doc: &'a L2Markup<'a>,
        frozen: bool,
        opens_v_pre: bool,
        ns: vize_relief::Namespace,
    },
    L2 {
        op: L2ElementOp<'a>,
        doc: &'a L2Markup<'a>,
        surface: Option<&'a vize_l1::markup::Element<'a>>,
        frozen: bool,
        /// A shared batch reads the same immutable classification for each
        /// rule. Unshared child/scope wrappers keep computing it on demand.
        kind: Option<MarkupElementKind>,
        /// The opening tag's items, matched once for every rule (`None` for a
        /// frozen element or a document without an arena).
        items: Option<&'a [L2Item<'a>]>,
    },
    /// An authored `<template>` carrier L2 unwrapped into a `ui.if` branch or
    /// `ui.for` region: its surface comes from L1, its children from the
    /// region it was unwrapped into.
    L2Carrier {
        element: &'a vize_l1::markup::Element<'a>,
        doc: &'a L2Markup<'a>,
        region: &'a [vize_l2::op::Op<'a>],
    },
}

/// Wrapper around a concrete element node.
#[derive(Clone, Copy)]
pub struct MarkupElement<'a> {
    pub(super) inner: MarkupElementInner<'a>,
    _marker: PhantomData<&'a ()>,
}

impl<'a> MarkupElement<'a> {
    /// Create a markup element wrapper from a Vue template node.
    pub const fn new(node: &'a ElementNode<'a>) -> Self {
        Self::from_inner(MarkupElementInner::Relief(node))
    }

    pub(super) const fn from_inner(inner: MarkupElementInner<'a>) -> Self {
        Self {
            inner,
            _marker: PhantomData,
        }
    }

    /// Wrap an L2 element-shaped op, locating its authored L1 element when the
    /// artifact carries a surface tree.
    pub(super) fn from_l2(op: L2ElementOp<'a>, doc: &'a L2Markup<'a>) -> Self {
        Self::from_l2_matching(op, doc, false)
    }

    /// [`from_l2`](Self::from_l2) for the element the document visitor hands
    /// to its rules. With `match_items` (a batch of rules) every rule that
    /// reads the opening tag replays one match kept in the template arena;
    /// elements wrapped elsewhere (children, scopes, walks) match on demand.
    pub(super) fn from_l2_matching(
        op: L2ElementOp<'a>,
        doc: &'a L2Markup<'a>,
        match_items: bool,
    ) -> Self {
        // HTML repairs can close a `v-pre` owner before the next L2 op.
        // The combined query retains that distinct authored scope and shares
        // the lookup only when both facts belong to the same surface tree.
        let (surface, frozen) = if doc.surface.is_none() || op.is_synthesized(doc) {
            (None, doc.frozen_at(op.span().start))
        } else {
            doc.surface_and_frozen_at(op.span().start)
        };
        let items = if match_items && !frozen {
            arena_items(doc, op.attributes(), op.bindings(), surface)
        } else {
            None
        };
        Self::from_inner(MarkupElementInner::L2 {
            op,
            doc,
            surface,
            frozen,
            kind: match_items.then(|| Self::l2_kind(op, surface, doc, frozen)),
            items,
        })
    }

    pub(super) const fn from_l2_carrier(
        element: &'a vize_l1::markup::Element<'a>,
        doc: &'a L2Markup<'a>,
        region: &'a [vize_l2::op::Op<'a>],
    ) -> Self {
        Self::from_inner(MarkupElementInner::L2Carrier {
            element,
            doc,
            region,
        })
    }

    /// Tag name.
    #[inline]
    pub fn tag(&self) -> &str {
        match self.inner {
            MarkupElementInner::Relief(node) => node.tag,
            MarkupElementInner::Authored { element, .. } => element.tag(),
            MarkupElementInner::L2 {
                surface: Some(element),
                ..
            } => element.tag(),
            MarkupElementInner::L2 { op, .. } => op.tag(),
            MarkupElementInner::L2Carrier { element, .. } => element.tag(),
        }
    }

    /// Element classification.
    #[inline]
    pub fn kind(&self) -> MarkupElementKind {
        match self.inner {
            MarkupElementInner::Authored {
                element,
                frozen,
                opens_v_pre,
                ..
            } => super::authored::kind(element, frozen, opens_v_pre),
            MarkupElementInner::Relief(node) => match node.tag_type {
                ElementType::Element => MarkupElementKind::Element,
                ElementType::Component => MarkupElementKind::Component,
                ElementType::Slot => MarkupElementKind::Slot,
                ElementType::Template => MarkupElementKind::Template,
            },
            MarkupElementInner::L2 {
                kind: Some(kind), ..
            } => kind,
            MarkupElementInner::L2 {
                op,
                surface,
                doc,
                frozen,
                ..
            } => Self::l2_kind(op, surface, doc, frozen),
            MarkupElementInner::L2Carrier { .. } => MarkupElementKind::Template,
        }
    }

    fn l2_kind(
        op: L2ElementOp<'a>,
        surface: Option<&'a vize_l1::markup::Element<'a>>,
        doc: &'a L2Markup<'a>,
        frozen: bool,
    ) -> MarkupElementKind {
        let fallback = match op {
            L2ElementOp::Slot(_) => return MarkupElementKind::Slot,
            L2ElementOp::Component(_) => MarkupElementKind::Component,
            L2ElementOp::Element(_) => MarkupElementKind::Element,
        };
        let tag = match surface {
            Some(element) => element.tag(),
            None => op.tag(),
        };
        if tag == "template" && l2_template_is_special(op, surface, doc) {
            MarkupElementKind::Template
        } else if surface.is_some() {
            // A template classifies the way the lint-mode parse does: a
            // component is active Vue syntax or a capitalized tag. L2's
            // element/component split is DOM resolution (`is_platform_tag`),
            // which the lint lane's rules and snapshots are not written
            // against.
            if is_component_tag(tag, !frozen) {
                MarkupElementKind::Component
            } else {
                MarkupElementKind::Element
            }
        } else {
            fallback
        }
    }

    /// Whether this node is a framework component.
    pub fn is_component(&self) -> bool {
        matches!(self.kind(), MarkupElementKind::Component)
    }

    /// Byte range in the original source.
    pub fn range(&self) -> ByteRange {
        match self.inner {
            MarkupElementInner::Relief(node) => relief_scopes::carrier_range(node),
            MarkupElementInner::Authored { element, doc, .. } => {
                super::authored::range(element, doc)
            }
            // The wrapper already matched this surface element once; reuse
            // its retained opening tag instead of searching the index again.
            MarkupElementInner::L2 {
                surface: Some(element),
                doc,
                ..
            } => super::authored::range(element, doc),
            // An implicit table owner (`tbody` / `tr`) is zero-width at the
            // tag name of the row or cell that opened it, as the parser's
            // tree construction records it.
            MarkupElementInner::L2 { op, doc, .. } if op.is_synthesized(doc) => {
                let at = op.span().start + 1;
                ByteRange::new(at, at)
            }
            MarkupElementInner::L2 { op, .. } => super::l2_range(op.span()),
            MarkupElementInner::L2Carrier { element, doc, .. } => {
                super::authored::range(element, doc)
            }
        }
    }

    /// Byte range of the opening tag (`<li v-for="…" …>`), the span
    /// eslint-plugin-vue reports for element-level findings. `source` is the
    /// text the element's offsets index (the lint context source).
    pub fn open_tag_range(&self, source: &str) -> ByteRange {
        match self.inner {
            MarkupElementInner::Relief(node) => {
                let start = node.loc.span.start;
                let mut from = start as usize + 1 + node.tag.len();
                for prop in &node.props {
                    from = from.max(prop.loc().span.end as usize);
                }
                let end = source
                    .get(from..)
                    .and_then(|rest| rest.find('>'))
                    .map_or(node.loc.span.end, |at| (from + at + 1) as u32);
                ByteRange::new(start, end.min(node.loc.span.end))
            }
            _ => self.range(),
        }
    }

    /// Visit direct child nodes, as authored.
    ///
    /// In a template an element that carries `v-if` / `v-for` is itself the
    /// child — the scope structure is what the visitor's scope hooks carry.
    /// A JSX conditional or list is an expression, so it is one
    /// [`MarkupNode::If`] / [`MarkupNode::For`] (as is an `IfNode` /
    /// `ForNode` in a lowered JSX root).
    pub fn walk_children(&self, visitor: &mut impl FnMut(MarkupNode<'a>)) {
        match self.inner {
            MarkupElementInner::Authored {
                element,
                doc,
                frozen,
                ns,
                ..
            } => super::authored::walk_children(element, doc, frozen, ns, visitor),
            MarkupElementInner::Relief(node) => {
                for child in &node.children {
                    visitor(MarkupNode::from_relief_child(child));
                }
            }
            MarkupElementInner::L2 { op, doc, .. } => {
                super::l2::children::walk_nodes(doc, op.children(), visitor);
            }
            MarkupElementInner::L2Carrier { doc, region, .. } => {
                super::l2::children::walk_nodes(doc, region, visitor);
            }
        }
    }
}
