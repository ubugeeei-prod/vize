// One-shot entry points: parse → lower → L2 transform → emit, and the
// two-half render module the dual-run compares.

use vize_shared_lib::pass::NoObserver;
use vize_shared_lib::{Allocator, String, TemplateSyntaxMode};

use vize_ir_l1_to_l2::lower::LegacyCaps;

use super::budget::emit_dom_source_with_options_and_observer;
use super::helper::RuntimeHelpers;
use super::options::DomEmitOptions;
use super::{EmitError, emit_dom_source_with_caps_observed};

/// One DOM render module, split the way the shipped codegen splits it
/// (`CodegenResult::{preamble, code}`) so a dual-run can compare each
/// half and the concatenated form the DOM snapshots use.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DomEmit {
    /// Helper destructure (`const { … } = Vue\n`).
    pub preamble: String,
    /// The `function render(…)` body, no trailing newline after `}`.
    pub code: String,
    /// Emission-recorded section boundaries in the same buffers.
    pub sections: DomEmitSections,
    /// The runtime helpers [`DomEmit::preamble`] imports.
    pub helpers: RuntimeHelpers,
}

/// Byte offsets of the structural sections of one L2 DOM render module.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DomEmitSections {
    /// Byte length of the import/destructure section at the start of
    /// [`DomEmit::preamble`]. Hoisted declarations, when present, follow it.
    pub imports_len: usize,
    /// Byte range in [`DomEmit::code`] covering component/directive/filter
    /// resolution statements inside the render function.
    pub assets_start: usize,
    pub assets_end: usize,
    /// Byte range in [`DomEmit::code`] covering the root `return` expression.
    pub return_expr_start: usize,
    pub return_expr_end: usize,
}

impl DomEmit {
    /// `preamble + "\\n" + code` — the same concatenation
    /// `vize_compiler_vdom` snapshots pin.
    #[must_use]
    pub fn assembled(&self) -> String {
        let mut out = self.preamble.clone();
        out.push('\n');
        out.push_str(self.code.as_str());
        out
    }
}

/// Parse → lower → L2 transform → emit. The comparator's one-shot entry
/// so atelier_dom tests do not re-derive the pipeline.
pub fn emit_dom_source<'a>(
    allocator: &'a Allocator,
    source: &'a str,
) -> Result<DomEmit, EmitError> {
    emit_dom_source_with_caps(allocator, source, LegacyCaps::VUE3)
}

/// [`emit_dom_source`] under an explicit Vue dialect capability set.
pub fn emit_dom_source_with_caps<'a>(
    allocator: &'a Allocator,
    source: &'a str,
    caps: LegacyCaps,
) -> Result<DomEmit, EmitError> {
    emit_dom_source_with_caps_observed(allocator, source, caps).map(|observed| observed.emit)
}

/// [`emit_dom_source_with_caps`] under explicit [`DomEmitOptions`].
pub fn emit_dom_source_with_options<'a>(
    allocator: &'a Allocator,
    source: &'a str,
    caps: LegacyCaps,
    options: &DomEmitOptions<'_>,
) -> Result<DomEmit, EmitError> {
    let mut observer = NoObserver;
    emit_dom_source_with_options_and_observer(
        allocator,
        source,
        caps,
        options,
        &mut observer,
        TemplateSyntaxMode::Standard,
        false,
        false,
        true,
        None,
    )
    .map(|observed| observed.emit)
}

/// SFC-only variant that refuses malformed slot parameters before assembly.
#[doc(hidden)]
pub fn emit_dom_source_strict_slots_with_options<'a>(
    allocator: &'a Allocator,
    source: &'a str,
    caps: LegacyCaps,
    options: &DomEmitOptions<'_>,
) -> Result<DomEmit, EmitError> {
    let mut observer = NoObserver;
    emit_dom_source_with_options_and_observer(
        allocator,
        source,
        caps,
        options,
        &mut observer,
        TemplateSyntaxMode::Standard,
        true,
        false,
        true,
        None,
    )
    .map(|observed| observed.emit)
}
