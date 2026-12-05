//! Borrowed headers for explicitly declared source-header-only consumers.

use super::{L2Markup, L2Origin, LintL2Template, texts};
#[cfg(test)]
use crate::markup::{MarkupDocument, MarkupDocumentInner};
use vize_l1::markup::SurfaceTree;
use vize_l1_to_l2::Lowered;
use vize_l2::provenance::ProvenanceSink;

impl<'a> L2Markup<'a> {
    pub(super) fn from_lowered_unindexed<P>(
        lowered: &'a Lowered<'a, P>,
        surface: &'a SurfaceTree<'a>,
    ) -> Self {
        Self {
            root: &lowered.artifact.root,
            source: lowered.artifact.source,
            op_count: lowered.op_count,
            origin: L2Origin::Template,
            texts: Some(&lowered.artifact.texts),
            text_index: texts::EMPTY,
            allocator: Some(lowered.allocator),
            surface: Some(surface),
            authored: None,
            surface_index: None,
            authored_index: None,
            jsx_syntax: None,
        }
    }
}

impl<P: ProvenanceSink + Default> LintL2Template<'_, P> {
    /// The source factory reported neither parse errors nor authored-tree
    /// repairs. This alone does not authorize skipping callback recording.
    pub(crate) fn source_headers_have_original_shape(&self) -> bool {
        self.errors.is_empty() && self.authored.is_none()
    }

    /// Build the ordinary complete facade with private normal-header facts.
    pub(crate) fn markup_with_lint_headers(&self) -> L2Markup<'_> {
        L2Markup::from_lowered_with_lint_headers(&self.lowered, &self.tree)
            .with_authored(self.authored.as_ref().unwrap_or(&self.tree))
    }

    /// Only the selected registered Document consumers' explicit requirement
    /// packet can authorize omitting indexes. Ordinary consumers use markup().
    pub(crate) fn source_header_markup(&self) -> L2Markup<'_> {
        let mut markup = L2Markup::from_lowered_unindexed(&self.lowered, &self.tree);
        markup.authored = Some(self.authored.as_ref().unwrap_or(&self.tree));
        markup
    }
}

#[cfg(test)]
impl MarkupDocument<'_> {
    pub(crate) fn template_index_readiness(&self) -> Option<(bool, bool, bool)> {
        match self.inner {
            MarkupDocumentInner::L2(markup) => Some((
                !markup.text_index.is_empty(),
                markup.surface_index.is_some(),
                markup.authored_index.is_some(),
            )),
            MarkupDocumentInner::Relief(_) => None,
        }
    }
}
