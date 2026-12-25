//! pug L1 → L2 (Davinci P4-12c, charter #12).
//!
//! # The shape: desugar at L1, one Vue lowering
//!
//! A pug template lowers in two steps. [`derive_template`] replays the
//! pinned `pug@3.0.4` code generator (`doctype: "html"`, `pretty: false`,
//! the options every Vue toolchain passes) over the lossless pug tree and
//! yields the **derived Vue template** — byte-identical to pug's HTML for
//! the static subset — plus a [`PugSourceMap`] from every derived byte
//! back to the authored pug byte it came from. [`lower_pug`] then parses
//! that template into the Vue L1 surface and runs the one Vue lowering
//! ([`crate::lower`]), so pug and HTML templates share every L2 lane —
//! DOM, Vapor and SSR compile, Patina, the L2 passes — with no second
//! lowering to drift (charter #26), and a pug template compiles to exactly
//! what its pug-rendered HTML compiles to by construction.
//!
//! L2 spans stay measured against the derived template; consumers map a
//! span to the authored pug through [`PugSourceMap::to_pug`], and
//! [`PugLowered::diagnostics`] is already in pug coordinates.
//!
//! # Build-time code
//!
//! pug runs its template function once, with no component data, so code
//! built from literals and the template's own bindings has one value.
//! Conditionals, iteration, `- var` declarations, `=` code, `#{…}`
//! interpolation, attribute values and `&attributes` are evaluated to
//! that value (`eval`, `control`, `attr_object`), and mixins expand as
//! closures over the frames they are written in (`mixin`, `scope`).
//!
//! # Refusal
//!
//! Includes are read through the host's [`PugIncludes`] (`include`),
//! resolved against the file that names them.
//!
//! What needs a JavaScript engine at build time — names the template does
//! not define, calls of JavaScript functions, `extends`/named `block`s,
//! `case`, `while`, filters, `doctype` — and includes on a surface that
//! reads no files are refused with an error diagnostic at the construct;
//! nothing is emitted for it.

mod attr_object;
mod attrs;
mod check;
mod control;
mod emit;
#[cfg(test)]
mod escaped_value_tests;
mod eval;
mod heads;
mod include;
mod jade;
mod literal;
mod map;
mod mixin;
mod ops;
#[cfg(test)]
mod oversize_tests;
mod refusal;
mod scope;
mod value;
mod view;

use alloc::vec::Vec as StdVec;

use vize_ir_l1::markup::pug::{PugError, PugErrorCode, PugProfile, PugTree, parse_pug_profiled};
use vize_shared_lib::diag::{Diagnostic, Severity};
use vize_shared_lib::{Allocator, Span, String};

pub use include::{MAX_INCLUDE_BYTES, PugIncludes};
pub use map::PugSourceMap;
pub use view::PugBlockView;

use crate::Lowered;

/// A pug template desugared into its Vue template.
#[derive(Debug, Clone)]
pub struct PugTemplate {
    /// The derived Vue template (pug's HTML rendering).
    pub html: String,
    /// Derived byte → authored pug byte.
    pub map: PugSourceMap,
    /// Surface errors and refusals, in authored pug coordinates.
    pub diagnostics: StdVec<Diagnostic>,
    /// The resolved names of the files the template includes.
    pub dependencies: StdVec<String>,
}

impl PugTemplate {
    /// Whether any diagnostic is an error (the template does not compile).
    pub fn has_errors(&self) -> bool {
        self.first_error().is_some()
    }

    /// The first error in source order.
    pub fn first_error(&self) -> Option<&Diagnostic> {
        self.diagnostics
            .iter()
            .find(|diagnostic| diagnostic.severity() == Severity::Error)
    }
}

/// Which derived template to produce.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum PugRendering {
    /// Byte-identical to the pinned `pug` rendering — what compiles.
    #[default]
    Pug,
    /// The same elements, attributes, values and text, with the merged
    /// `class` attribute at its authored position instead of hoisted to
    /// the front as pug does. Compile semantics are unchanged; tools that
    /// judge authored attribute order (lint) read this view.
    AuthoredOrder,
}

/// Desugar a parsed pug tree into its Vue template.
#[must_use]
pub fn derive_template(tree: &PugTree<'_>, errors: &[PugError]) -> PugTemplate {
    derive_template_with(tree, errors, PugRendering::Pug)
}

/// [`derive_template`] with an explicit [`PugRendering`].
#[must_use]
pub fn derive_template_with(
    tree: &PugTree<'_>,
    errors: &[PugError],
    rendering: PugRendering,
) -> PugTemplate {
    derive_template_including(tree, errors, rendering, None, None)
}

/// [`derive_template_with`] reading includes through `reader`, resolved
/// against `filename` (the template's file).
/// Includes are limited per compilation to 4096 loads and expansions,
/// 16 MiB total included source, and 16 MiB derived output. Cycles and
/// chains deeper than 32 are refused independently.
#[must_use]
pub fn derive_template_including(
    tree: &PugTree<'_>,
    errors: &[PugError],
    rendering: PugRendering,
    filename: Option<&str>,
    reader: Option<&mut dyn PugIncludes>,
) -> PugTemplate {
    // A source L1 could not address was not parsed: refuse it before the
    // emitter reserves a buffer the size of the source.
    if let Some(error) = errors
        .iter()
        .find(|error| error.code == PugErrorCode::SourceTooLarge)
    {
        return PugTemplate {
            html: Default::default(),
            map: PugSourceMap::default(),
            diagnostics: alloc::vec![crate::exemptions::surface_syntax(
                Span::new(error.offset, error.offset),
                error.code.message(),
            )],
            dependencies: StdVec::new(),
        };
    }
    let arena = Allocator::default();
    let includes = include::Includes::new(&arena, reader.is_some(), filename);
    let mut emitter = emit::Emitter::new(tree, rendering, includes);
    for error in errors {
        emitter.diagnostics.push(crate::exemptions::surface_syntax(
            Span::new(error.offset, error.offset),
            error.code.message(),
        ));
    }
    if let Some(reader) = reader {
        emitter.load_includes(&tree.nodes, 0, reader);
    }
    emitter.nodes(&tree.nodes);
    emitter.check_uncalled();
    // Code that runs more than once (a loop body, a mixin) reports once.
    emitter
        .diagnostics
        .sort_by_key(|diagnostic| (diagnostic.span.start, diagnostic.span.end));
    emitter.diagnostics.dedup();
    PugTemplate {
        html: emitter.html,
        map: emitter.map,
        diagnostics: emitter.diagnostics,
        dependencies: emitter.includes.dependencies,
    }
}

/// Parse and desugar pug template content in one call.
#[must_use]
pub fn derive_template_source(source: &str) -> PugTemplate {
    derive_template_source_with(source, PugRendering::Pug)
}

/// [`derive_template_source`] with an explicit [`PugRendering`].
#[must_use]
pub fn derive_template_source_with(source: &str, rendering: PugRendering) -> PugTemplate {
    derive_template_source_profiled(source, rendering, PugProfile::Pug3)
}

/// [`derive_template_source_with`] for a template written in `profile`.
#[must_use]
pub fn derive_template_source_profiled(
    source: &str,
    rendering: PugRendering,
    profile: PugProfile,
) -> PugTemplate {
    let allocator = Allocator::default();
    let (tree, errors) = parse_pug_profiled(&allocator, source, profile);
    derive_template_with(&tree, &errors, rendering)
}

/// [`derive_template_source_with`] reading includes through `reader`.
#[must_use]
pub fn derive_template_source_including(
    source: &str,
    rendering: PugRendering,
    filename: &str,
    reader: &mut dyn PugIncludes,
) -> PugTemplate {
    derive_template_source_including_profiled(source, rendering, filename, reader, PugProfile::Pug3)
}

/// [`derive_template_source_including`] for a template written in `profile`.
#[must_use]
pub fn derive_template_source_including_profiled(
    source: &str,
    rendering: PugRendering,
    filename: &str,
    reader: &mut dyn PugIncludes,
    profile: PugProfile,
) -> PugTemplate {
    let allocator = Allocator::default();
    let (tree, errors) = parse_pug_profiled(&allocator, source, profile);
    derive_template_including(&tree, &errors, rendering, Some(filename), Some(reader))
}

/// A pug template lowered to L2 through its derived Vue template.
pub struct PugLowered<'a> {
    pub template: PugTemplate,
    /// The derived template, arena-resident; `lowered`'s spans index it.
    pub html: &'a str,
    pub lowered: Lowered<'a>,
    /// Every diagnostic — pug surface, refusal and the Vue lowering's —
    /// in authored pug coordinates.
    pub diagnostics: StdVec<Diagnostic>,
}

/// Lower a pug tree to L2. Total: any input yields ops and/or diagnostics.
#[must_use]
pub fn lower_pug<'a>(
    allocator: &'a Allocator,
    tree: &PugTree<'a>,
    errors: &[PugError],
) -> PugLowered<'a> {
    let template = derive_template(tree, errors);
    let html = allocator.alloc_str(&template.html);
    let (surface, surface_errors) = vize_ir_l1::markup::parse(allocator, html);
    let lowered = crate::lower(allocator, &surface, &surface_errors);
    let mut diagnostics = template.diagnostics.clone();
    for diagnostic in &lowered.diagnostics {
        let mut mapped = diagnostic.clone();
        mapped.span = template.map.to_pug(mapped.span);
        for part in &mut mapped.parts {
            part.span = template.map.to_pug(part.span);
        }
        diagnostics.push(mapped);
    }
    PugLowered {
        template,
        html,
        lowered,
        diagnostics,
    }
}
