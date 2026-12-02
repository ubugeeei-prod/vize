//! [`MarkupText`] and the [`MarkupNode`] child view.

use super::element::MarkupElement;
use super::l2::L2Markup;
use super::loc_to_range;
use crate::ir::ByteRange;
use std::marker::PhantomData;
use vize_relief::{TemplateChildNode, TextNode};

#[derive(Clone, Copy)]
enum MarkupTextInner<'a> {
    Relief(&'a TextNode<'a>),
    Static {
        content: &'a str,
        range: ByteRange,
    },
    Encoded {
        content: &'a str,
        document: &'a L2Markup<'a>,
        range: ByteRange,
    },
}

/// Text node view.
#[derive(Clone, Copy)]
pub struct MarkupText<'a> {
    inner: MarkupTextInner<'a>,
    _marker: PhantomData<&'a ()>,
}

impl<'a> MarkupText<'a> {
    const fn from_inner(inner: MarkupTextInner<'a>) -> Self {
        Self {
            inner,
            _marker: PhantomData,
        }
    }

    pub(super) const fn from_relief(node: &'a TextNode) -> Self {
        Self::from_inner(MarkupTextInner::Relief(node))
    }

    pub(super) const fn from_static(content: &'a str, range: ByteRange) -> Self {
        Self::from_inner(MarkupTextInner::Static { content, range })
    }

    /// A retained L2 text slice, decoded only when a rule reads its content.
    pub(super) const fn from_l2(
        content: &'a str,
        document: &'a L2Markup<'a>,
        range: ByteRange,
    ) -> Self {
        Self::from_inner(MarkupTextInner::Encoded {
            content,
            document,
            range,
        })
    }

    /// Raw text content.
    pub fn content(&self) -> &'a str {
        match self.inner {
            MarkupTextInner::Relief(node) => node.content,
            MarkupTextInner::Static { content, .. } => content,
            MarkupTextInner::Encoded {
                content, document, ..
            } => document.static_part_text(content),
        }
    }

    /// Byte range.
    pub fn range(&self) -> ByteRange {
        match self.inner {
            MarkupTextInner::Relief(node) => loc_to_range(&node.loc),
            MarkupTextInner::Static { range, .. } | MarkupTextInner::Encoded { range, .. } => range,
        }
    }

    /// Whether the text contains any non-whitespace content.
    pub fn is_significant(&self) -> bool {
        if let MarkupTextInner::Encoded { content, .. } = self.inner {
            // A literal non-whitespace scalar cannot disappear during entity
            // decoding. Only an initial reference may decode to whitespace.
            match content.trim_start().chars().next() {
                None => return false,
                Some('&') => {}
                Some(_) => return true,
            }
        }
        !self.content().trim().is_empty()
    }
}

/// Direct child node view.
#[derive(Clone, Copy)]
pub enum MarkupNode<'a> {
    /// Concrete element.
    Element(MarkupElement<'a>),
    /// Text node.
    Text(MarkupText<'a>),
    /// Comment node.
    Comment(ByteRange),
    /// Interpolation node.
    Interpolation(ByteRange),
    /// A JSX conditional expression (`cond && <x/>`, a ternary).
    If(ByteRange),
    /// A JSX list expression (`items.map(...)`).
    For(ByteRange),
    /// Any other node that is currently not projected.
    Other(ByteRange),
}

impl<'a> MarkupNode<'a> {
    /// One Relief child as authored: a raw template's `v-if` / `v-for`
    /// carrier is an element; a lowered JSX root's `IfNode` / `ForNode` is a
    /// scope node.
    pub(super) fn from_relief_child(child: &'a TemplateChildNode<'a>) -> Self {
        match child {
            TemplateChildNode::Element(element) => Self::Element(MarkupElement::new(element)),
            TemplateChildNode::Text(text) => Self::Text(MarkupText::from_relief(text)),
            TemplateChildNode::Comment(comment) => Self::Comment(loc_to_range(&comment.loc)),
            TemplateChildNode::Interpolation(interpolation) => {
                Self::Interpolation(loc_to_range(&interpolation.loc))
            }
            TemplateChildNode::If(if_node) => Self::If(loc_to_range(&if_node.loc)),
            TemplateChildNode::For(for_node) => Self::For(loc_to_range(&for_node.loc)),
            other => Self::Other(loc_to_range(other.loc())),
        }
    }
}

#[cfg(test)]
mod tests;
