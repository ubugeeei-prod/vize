// The DOM render module with the links from its render code to the template.

use alloc::vec::Vec;

use super::{
    DomEmit, DomEmitOptions, EmitError, LegacyCaps, NoObserver,
    emit_dom_source_with_options_and_observer_linked,
};
use crate::write::SpanLink;

use super::super::buf::DomRecorded;
use vize_l0::{Allocator, TemplateSyntaxMode};

/// A DOM render module and the template links over its render code
/// ([`DomEmit::code`]), recorded while it was written.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecordedDomEmit {
    /// The module, byte-identical to the one an unrecorded emit returns.
    pub emit: DomEmit,
    /// Links from [`DomEmit::code`] bytes to `source` bytes, in emission
    /// order: the links the compatibility codegen's document keeps.
    pub links: Vec<SpanLink>,
}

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
) -> Result<RecordedDomEmit, EmitError> {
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
        None,
    )
    .map(|(observed, links)| RecordedDomEmit {
        emit: observed.emit,
        links: links.into_recorded().into_links(),
    })
}
