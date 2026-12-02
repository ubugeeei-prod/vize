//! The lossless selected source, lowered once before its owner is frozen.
use crate::{Lowered, lower_source_block};
use vize_l0::{
    Allocator, SourceBlock, Span,
    pass::{PassFailure, PassObserver},
};
use vize_l1::{
    container::vue::CheckedTemplateBlock,
    markup::{SurfaceError, SurfaceTree, parse_with_options},
};

/// One original template for source-aware compiler and tooling requests.
/// The retained syntax includes trivia and recovery. L2 spans address the
/// original file. Sibling script bindings remain outside this structural query.
///
/// Its original lowering cannot be replaced before the owner is consumed:
/// ```compile_fail
/// use vize_l1_to_l2::{Lowered, pass::template::ParsedTemplate};
/// fn replace<'a>(parsed: &mut ParsedTemplate<'a>, foreign: Lowered<'a>) {
///     parsed.l2ir = foreign;
/// }
/// ```
pub struct ParsedTemplate<'a> {
    block: SourceBlock<'a>,
    open_tag: Span,
    l1ir: SurfaceTree<'a>,
    syntax_errors: &'a [SurfaceError],
    l2ir: Lowered<'a>,
}

impl<'a> ParsedTemplate<'a> {
    /// Parse and lower the selected block without attaching analysis facts.
    #[must_use]
    pub fn parse(arena: &'a Allocator, selected: CheckedTemplateBlock<'_, 'a>) -> Self {
        let block = selected.block();
        let (l1ir, syntax_errors) =
            parse_with_options(arena, block.source(), selected.surface_options());
        let syntax_errors = syntax_errors.into_arena_slice();
        let l2ir = lower_source_block(arena, &l1ir, syntax_errors, block);
        Self {
            block,
            open_tag: selected.open_tag(),
            l1ir,
            syntax_errors,
            l2ir,
        }
    }

    /// Consume the unanalysed owner and return an immutable owner plus payload.
    /// The frozen result cannot be submitted as a new parsed owner. Product
    /// query constructors choose their provider above L2.
    pub fn freeze_with<A, O: PassObserver>(
        mut self,
        observer: &mut O,
        analyze: impl FnOnce(&mut Lowered<'a>, &mut O) -> Result<A, PassFailure>,
    ) -> Result<(FrozenTemplate<'a>, A), PassFailure> {
        let analysis = analyze(&mut self.l2ir, observer)?;
        Ok((FrozenTemplate { parsed: self }, analysis))
    }

    #[must_use]
    pub fn block(&self) -> SourceBlock<'a> {
        self.block
    }
    /// Whole-file byte range of the original opening template tag.
    #[must_use]
    pub fn open_tag(&self) -> Span {
        self.open_tag
    }
    #[must_use]
    pub fn l1ir(&self) -> &SurfaceTree<'a> {
        &self.l1ir
    }
    #[must_use]
    pub fn syntax_errors(&self) -> &[SurfaceError] {
        self.syntax_errors
    }
    #[must_use]
    pub fn l2ir(&self) -> &Lowered<'a> {
        &self.l2ir
    }
}

/// An immutable source owner after its selected provider has run.
/// No public conversion returns the parsed state or a mutable lowering.
///
/// ```compile_fail
/// use vize_l1_to_l2::pass::template::FrozenTemplate;
/// fn edit(owner: &mut FrozenTemplate<'_>) {
///     owner.l2ir().artifact.root.ops.clear();
/// }
/// ```
pub struct FrozenTemplate<'a> {
    parsed: ParsedTemplate<'a>,
}

impl<'a> FrozenTemplate<'a> {
    #[must_use]
    pub fn block(&self) -> SourceBlock<'a> {
        self.parsed.block()
    }
    #[must_use]
    pub fn open_tag(&self) -> Span {
        self.parsed.open_tag()
    }
    #[must_use]
    pub fn l1ir(&self) -> &SurfaceTree<'a> {
        self.parsed.l1ir()
    }
    #[must_use]
    pub fn syntax_errors(&self) -> &[SurfaceError] {
        self.parsed.syntax_errors()
    }
    #[must_use]
    pub fn l2ir(&self) -> &Lowered<'a> {
        self.parsed.l2ir()
    }
}
