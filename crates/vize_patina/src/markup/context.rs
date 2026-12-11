//! [`MarkupContext`]: the context handed to [`MarkupRule`](super::MarkupRule) callbacks.

use super::element::MarkupElement;
use super::{MarkupDocument, MarkupDocumentInner};
use crate::context::LintContext;
use crate::ir::TemplateSyntax;
use vize_croquis::Croquis;
use vize_l0::SmallVec;
use vize_l1::markup::tsrx::Region as TsrxRegion;

/// Context handed to [`MarkupRule`](super::MarkupRule) callbacks.
///
/// Thin wrapper over the existing [`LintContext`] (so rules keep the full
/// diagnostic / fix / semantic API and `ByteRange`-based reporting via
/// [`LintContext::error_at`] and friends) plus the document-level metadata a
/// markup rule typically needs: source syntax, whether the input is a template
/// or JSX, and the optional [`Croquis`].
pub struct MarkupContext<'ctx, 'a> {
    pub(super) lint: &'ctx mut LintContext<'a>,
    syntax: TemplateSyntax,
    is_template: bool,
    analysis: Option<&'a Croquis>,
    tsrx_regions: &'a [TsrxRegion<'a>],
    element_stack: SmallVec<[MarkupElement<'a>; 32]>,
}

impl<'ctx, 'a> MarkupContext<'ctx, 'a> {
    /// Build a markup context from a [`LintContext`] and the document being
    /// linted.
    ///
    /// Semantic analysis is taken from the document's [`MarkupDocument::analysis`]
    /// when present; callers that only have analysis on the [`LintContext`]
    /// should attach it to the document with [`MarkupDocument::with_analysis`].
    pub fn new(lint: &'ctx mut LintContext<'a>, document: &MarkupDocument<'a>) -> Self {
        Self {
            syntax: document.syntax(),
            is_template: document.is_template(),
            analysis: document.analysis(),
            tsrx_regions: match document.inner {
                MarkupDocumentInner::L2(markup) => markup.tsrx_regions(lint.source),
                MarkupDocumentInner::Relief(_) => &[],
            },
            element_stack: SmallVec::new(),
            lint,
        }
    }

    /// Mutable access to the underlying [`LintContext`], for reporting
    /// diagnostics and reaching the full semantic API.
    #[inline]
    pub fn lint(&mut self) -> &mut LintContext<'a> {
        &mut *self.lint
    }

    /// The document's template syntax.
    #[inline]
    pub fn syntax(&self) -> TemplateSyntax {
        self.syntax
    }

    /// Whether the document is a Vue template (rather than JSX/TSX). Useful for
    /// directive-only semantics that have no JSX analogue.
    #[inline]
    pub fn is_template(&self) -> bool {
        self.is_template
    }

    /// Whether the document is JSX/TSX.
    #[inline]
    pub fn is_jsx(&self) -> bool {
        !self.is_template
    }

    /// Original TSRX markup regions in source order, including folded regions.
    pub(crate) fn tsrx_regions(&self) -> &'a [TsrxRegion<'a>] {
        self.tsrx_regions
    }

    /// The optional [`Croquis`] semantic analysis for this document.
    #[inline]
    pub fn analysis(&self) -> Option<&'a Croquis> {
        self.analysis
    }

    /// Current element being visited.
    ///
    /// The current element is pushed before [`super::MarkupRule::enter_element`] and
    /// popped after [`super::MarkupRule::exit_element`], matching the legacy template
    /// visitor's [`LintContext`] element-stack timing.
    #[inline]
    pub fn current_element(&self) -> Option<MarkupElement<'a>> {
        self.element_stack.last().copied()
    }

    /// Parent element of the current markup element, if any.
    #[inline]
    pub fn parent_element(&self) -> Option<MarkupElement<'a>> {
        self.element_stack
            .get(self.element_stack.len().checked_sub(2)?)
            .copied()
    }

    /// Ancestor elements of the current markup element, root first.
    #[inline]
    pub fn ancestor_elements(&self) -> impl DoubleEndedIterator<Item = MarkupElement<'a>> + '_ {
        let ancestor_len = self.element_stack.len().saturating_sub(1);
        self.element_stack
            .get(..ancestor_len)
            .unwrap_or_default()
            .iter()
            .copied()
    }

    /// Check whether any ancestor of the current element matches `predicate`.
    #[inline]
    pub fn has_ancestor(&self, predicate: impl FnMut(MarkupElement<'a>) -> bool) -> bool {
        self.ancestor_elements().any(predicate)
    }

    /// Compatibility query for rules that used the removed direct OXC facade.
    /// Product projections expose render roots and their children, so this is
    /// always false; JSX expressions passed as props are outside that traversal.
    #[inline]
    pub const fn is_jsx_attribute_value(&self) -> bool {
        false
    }

    #[inline]
    pub(super) fn push_element(&mut self, element: MarkupElement<'a>) {
        self.element_stack.push(element);
    }

    #[inline]
    pub(super) fn pop_element(&mut self) -> Option<MarkupElement<'a>> {
        self.element_stack.pop()
    }
}
