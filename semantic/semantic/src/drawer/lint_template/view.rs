//! One compatibility projection shared by every reader of a template.

use vize_relief::RootNode;

use super::{CompatibilityRoot, LintTemplate, ProjectionIndex};

/// The Relief view of one lowered template and the L2 indexes it was built
/// from.
///
/// Semantic analysis, the template rules and the script rules all read the
/// same view. Whoever owns the lowered template builds it once and lends it
/// through [`LintTemplate::with_view`].
pub struct CompatibilityView<'a> {
    pub(super) index: ProjectionIndex<'a>,
    pub(super) root: RootNode<'a>,
}

impl<'a> CompatibilityView<'a> {
    /// Project `template`.
    #[must_use]
    pub fn new(template: LintTemplate<'_, 'a>) -> Self {
        let index = ProjectionIndex::new(template);
        let root = CompatibilityRoot {
            allocator: template.allocator,
            surface: template.surface,
            index: &index,
        }
        .build();
        Self { index, root }
    }
}
