//! Upper adapter for the neutral grouped query over a canonical lowering.

use vize_l0::pass::{PassFailure, PassObserver};
use vize_l1_to_l2::Lowered;
use vize_l2::provenance::ProvenanceSink;
pub use vize_l3::decision::template_queries::{PLAN, TemplateAnalysis};

/// Run one shared static/complexity traversal without moving its original root.
pub fn analyze<P: ProvenanceSink, O: PassObserver>(
    lowered: &mut Lowered<'_, P>,
    observer: &mut O,
) -> Result<TemplateAnalysis, PassFailure> {
    vize_l3::decision::template_queries::analyze(
        &lowered.artifact.root,
        lowered.op_count,
        &mut lowered.artifact.provenance,
        observer,
    )
}

/// The closed grouped query over one original parsed owner.
/// Only this constructor attaches canonical L3 facts, and the consumed owner
/// cannot return to the parsed state or expose a mutable lowering.
///
/// A parsed owner follows the one canonical construction path:
/// ```no_run
/// use vize_l0::pass::{NoObserver, PassFailure};
/// use vize_l1_to_l2::pass::template::ParsedTemplate;
/// use vize_l4::targets::dom::analysis::template::TemplateQuery;
/// fn canonical<'a>(parsed: ParsedTemplate<'a>) -> Result<TemplateQuery<'a>, PassFailure> {
///     TemplateQuery::analyze(parsed, &mut NoObserver)
/// }
/// ```
/// Foreign owned facts cannot construct a query:
/// ```compile_fail
/// use vize_l1_to_l2::pass::template::FrozenTemplate;
/// use vize_l4::targets::dom::analysis::template::{TemplateAnalysis, TemplateQuery};
/// fn attach<'a>(owner: FrozenTemplate<'a>, analysis: TemplateAnalysis) -> TemplateQuery<'a> {
///     TemplateQuery { owner, analysis }
/// }
/// ```
/// A frozen result cannot be submitted as a new parsed owner:
/// ```compile_fail
/// use vize_l0::pass::NoObserver;
/// use vize_l1_to_l2::pass::template::FrozenTemplate;
/// use vize_l4::targets::dom::analysis::template::TemplateQuery;
/// fn reenter(owner: FrozenTemplate<'_>) {
///     let _ = TemplateQuery::analyze(owner, &mut NoObserver);
/// }
/// ```
#[cfg(feature = "original-template-queries")]
pub struct TemplateQuery<'a> {
    owner: vize_l1_to_l2::pass::template::FrozenTemplate<'a>,
    analysis: TemplateAnalysis,
}

#[cfg(feature = "original-template-queries")]
impl<'a> TemplateQuery<'a> {
    /// Consume one parsed owner and compute its genuine shared L3 analysis.
    pub fn analyze<O: PassObserver>(
        parsed: vize_l1_to_l2::pass::template::ParsedTemplate<'a>,
        observer: &mut O,
    ) -> Result<Self, PassFailure> {
        let (owner, analysis) = parsed.freeze_with(observer, analyze)?;
        Ok(Self { owner, analysis })
    }

    /// The immutable original owner retains its source and syntax views below L2.
    #[must_use]
    pub fn owner(&self) -> &vize_l1_to_l2::pass::template::FrozenTemplate<'a> {
        &self.owner
    }

    #[must_use]
    pub fn l2ir(&self) -> &Lowered<'a> {
        self.owner.l2ir()
    }
    #[must_use]
    pub fn analysis(&self) -> &TemplateAnalysis {
        &self.analysis
    }
}
