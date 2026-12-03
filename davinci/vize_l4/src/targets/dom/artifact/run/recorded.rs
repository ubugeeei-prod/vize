//! Same-run source links for a caller's already produced canonical L2 owner.
use super::{DomEmitOptions, EmitError, L2Analyses, Lowered, emit_dom_observed_into};
use crate::targets::dom::artifact::{RecordedDomEmit, buf::DomRecorded};

/// Emit an existing lowered owner and record its original source links.
///
/// This performs no parsing or lowering. `links` index the returned render
/// function (`emit.code`); preamble bytes have no authored range. Recording
/// changes neither helper registration nor generated module bytes.
pub fn emit_dom_recorded_with_options<'f, P>(
    lowered: &'f Lowered<'_, P>,
    facts: &'f L2Analyses,
    options: &DomEmitOptions<'f>,
) -> Result<RecordedDomEmit, EmitError> {
    let mut recorded = DomRecorded::default();
    let observed =
        emit_dom_observed_into(lowered, facts, options, false, false, true, &mut recorded)?;
    let (links, composed) =
        recorded.into_parts(lowered.artifact.source, observed.emit.code.as_str());
    Ok(RecordedDomEmit {
        emit: observed.emit,
        links: links.into_links(),
        composed,
        budget: None,
    })
}
