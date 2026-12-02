// The DOM render module with the links from its render code to the template.

use super::{
    BudgetObserver, DomEmitBudget, DomEmitOptions, EmitError, LegacyCaps, NoObserver,
    SurfacePreflight, emit_dom_source_with_options_and_observer_linked,
};

use super::super::buf::DomRecorded;
use vize_l0::{Allocator, TemplateSyntaxMode};

pub use crate::targets::dom::artifact::RecordedDomEmit;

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
