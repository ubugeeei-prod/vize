// The DOM render module with the links from its render code to the template.

use alloc::vec::Vec;

use super::{
    BudgetObserver, DomEmit, DomEmitBudget, DomEmitOptions, EmitError, LegacyCaps, NoObserver,
    SurfacePreflight, emit_dom_source_with_options_and_observer_linked,
};
use crate::write::SpanLink;

use super::super::buf::DomRecorded;
use vize_shared_lib::{Allocator, Span, TemplateSyntaxMode};

/// A DOM render module and the template links over its render code
/// ([`DomEmit::code`]), recorded while it was written.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecordedDomEmit {
    /// The module, byte-identical to the one an unrecorded emit returns.
    pub emit: DomEmit,
    /// Links from [`DomEmit::code`] bytes to `source` bytes, in emission
    /// order: the links the compatibility codegen's document keeps.
    pub links: Vec<SpanLink>,
    /// The links only a map composed into a Vue file's carries (setup-binding
    /// tag reads, `v-for` aliases), each with the number of [`Self::links`]
    /// recorded before it.
    pub composed: Vec<(usize, SpanLink)>,
    /// The emit's walk budget, when it was observed.
    pub budget: Option<DomEmitBudget>,
}

impl RecordedDomEmit {
    /// Merge [`Self::composed`] into [`Self::links`], in emission order: the
    /// links of a map composed into a Vue file's. In place, from the back, so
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

/// [`super::emit_dom_source_with_options_captured_slot_scope_environment_and_syntax`]
/// that also records the render code's template links, for a source map
/// built from the same emit instead of a second codegen pass.
///
/// Inline so its emitter, the recording copy, is compiled only into the
/// crates that call it; a crate that never records builds none.
#[doc(hidden)]
#[inline]
#[expect(clippy::too_many_arguments, reason = "SFC emission inputs")]
pub fn emit_dom_source_recorded_with_options_slot_scope_environment_and_syntax(
    allocator: &Allocator,
    source: &str,
    caps: LegacyCaps,
    options: &DomEmitOptions<'_>,
    strict_slot_params: bool,
    no_slotted: bool,
    development: bool,
    syntax: TemplateSyntaxMode,
    preflight: Option<&mut dyn SurfacePreflight>,
    observe: bool,
) -> Result<RecordedDomEmit, EmitError> {
    let mut transform = BudgetObserver::new();
    let emitted = if observe {
        emit_dom_source_with_options_and_observer_linked::<_, DomRecorded>(
            allocator,
            source,
            caps,
            options,
            &mut transform,
            syntax,
            strict_slot_params,
            no_slotted,
            development,
            preflight,
        )
    } else {
        emit_dom_source_with_options_and_observer_linked::<_, DomRecorded>(
            allocator,
            source,
            caps,
            options,
            &mut NoObserver,
            syntax,
            strict_slot_params,
            no_slotted,
            development,
            preflight,
        )
    };
    emitted.map(|(observed, links)| {
        let (links, composed) = links.into_parts(source, observed.emit.code.as_str());
        RecordedDomEmit {
            budget: observe.then_some(DomEmitBudget {
                transform,
                emit_walks: 1,
                emit_visits: observed.emit_visits,
            }),
            emit: observed.emit,
            links: links.into_links(),
            composed,
        }
    })
}
