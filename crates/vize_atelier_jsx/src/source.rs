//! One generic parse/analysis pipeline, with a zero-sized ordinary root policy.

use crate::diagnostics::JsxDiagnostic;
use crate::syntax::RootProjection;
use crate::{JsxLang, Lowerer, LoweringOptions, SpanMapper, analyze, finder, parse};
use oxc_semantic::{Scoping, SemanticBuilder};
use vize_croquis::Croquis;
use vize_l0::Allocator;

pub(super) struct LowerParts<'a, P: RootProjection<'a>> {
    pub(super) roots: std::vec::Vec<P::Root>,
    pub(super) analysis: Croquis,
    pub(super) diagnostics: std::vec::Vec<JsxDiagnostic>,
    pub(super) custom_element_spans: std::vec::Vec<(u32, u32)>,
}

pub(super) fn lower_parts<'a, P: RootProjection<'a>>(
    bump: &'a Allocator,
    allocator: &oxc_allocator::Allocator,
    source: &'a str,
    lang: JsxLang,
    options: LoweringOptions<'_>,
) -> LowerParts<'a, P> {
    lower_parts_observing::<P, _>(bump, allocator, source, lang, options, |_, _| ()).0
}

/// Observe the original scope only after every root has been produced.
/// The ordinary path monomorphizes this with a zero-sized no-op observer.
pub(super) fn lower_parts_observing<'a, P: RootProjection<'a>, Observation>(
    bump: &'a Allocator,
    allocator: &oxc_allocator::Allocator,
    source: &'a str,
    lang: JsxLang,
    options: LoweringOptions<'_>,
    observe: impl FnOnce(&[P::Root], Option<&Scoping>) -> Observation,
) -> (LowerParts<'a, P>, Observation) {
    let parse_source = parse::prepare_source_for_parse(source, lang);
    let parsed = parse::parse_module(allocator, parse_source.as_ref(), lang);
    let scoping = Some(
        SemanticBuilder::new()
            .build(&parsed.program)
            .semantic
            .into_scoping(),
    );
    let mapper = SpanMapper::new(source);
    let mut lowerer = Lowerer::with_compat(bump, &mapper, options.compat, options.babel, scoping)
        .with_slot_parameter_types(options.preserve_slot_parameter_types);
    lowerer.collect_boolean_bindings(&parsed.program);
    for diagnostic in parsed.diagnostics {
        lowerer.report(diagnostic);
    }
    let roots =
        finder::lower_program_roots::<P>(&parsed.program, &mut lowerer, options.default_mode);
    let observed = observe(&roots, lowerer.scoping());
    let analysis = analyze::analyze_program(&parsed.program, source);
    let (diagnostics, custom_element_spans) = lowerer.into_compat_parts();
    (
        LowerParts {
            roots,
            analysis,
            diagnostics,
            custom_element_spans,
        },
        observed,
    )
}
