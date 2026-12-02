//! Recorded DOM output from the exact immutable input used by emission.

use super::buf::DomRecorded;
use super::run::emit_dom_observed_into;
use super::{DomEmit, DomEmitBudget, DomEmitOptions, EmitError, PreparedDom};
use crate::write::SpanLink;
use alloc::vec::Vec;
use vize_l0::Span;

#[cfg(test)]
mod tests;

/// A DOM render module and the template links over its render code
/// ([`DomEmit::code`]), recorded while it was written.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecordedDomEmit {
    /// The module, byte-identical to the one an unrecorded emit returns.
    pub emit: DomEmit,
    /// Links from [`DomEmit::code`] bytes to `source` bytes, in emission
    /// order: the links the compatibility codegen's document keeps.
    pub links: Vec<SpanLink>,
    /// Links inserted when composing into a host document (setup-binding
    /// tag reads, `v-for` aliases), each with the number of [`Self::links`]
    /// recorded before it.
    pub composed: Vec<(usize, SpanLink)>,
    /// The emit's walk budget, when it was observed.
    pub budget: Option<DomEmitBudget>,
}

impl RecordedDomEmit {
    /// Merge [`Self::composed`] into [`Self::links`], in emission order: the
    /// links of a map composed into a host document. In place, from the back, so
    /// one buffer holds them throughout.
    #[inline]
    pub fn merge_composed(&mut self) {
        let composed = core::mem::take(&mut self.composed);
        let mut from = self.links.len();
        let mut to = from + composed.len();
        self.links.reserve_exact(composed.len());
        self.links.resize(to, UNWRITTEN);
        for (at, link) in composed.into_iter().rev() {
            while from > at {
                from -= 1;
                to -= 1;
                self.links.swap(from, to);
            }
            to -= 1;
            if let Some(slot) = self.links.get_mut(to) {
                *slot = link;
            }
        }
    }
}

/// A place [`RecordedDomEmit::merge_composed`] fills.
const UNWRITTEN: SpanLink = SpanLink {
    generated: Span::new(0, 0),
    authored: Span::new(0, 0),
    name: None,
    segment: false,
};

/// Record spans during the same DOM walk over a sealed prepared owner.
/// No source parser, compatibility adapter or second emission is involved.
pub fn emit_dom_recorded_with_options<'f, P>(
    prepared: &'f PreparedDom<'_, '_, P>,
    options: &DomEmitOptions<'f>,
) -> Result<RecordedDomEmit, EmitError> {
    let mut recorded = DomRecorded::default();
    let observed = emit_dom_observed_into(prepared, options, false, false, true, &mut recorded)?;
    let source = prepared.lowered().artifact.source;
    let (links, composed) = recorded.into_parts(source, observed.emit.code.as_str());
    Ok(RecordedDomEmit {
        emit: observed.emit,
        links: links.into_links(),
        composed,
        budget: None,
    })
}
