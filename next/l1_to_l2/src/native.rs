//! Native Component surface → canonical L2, with one retained L1 expression parse.
//!
//! This bounded producer preserves whitespace and supports ordinary markup,
//! static attributes, mustaches and explicit static named binds.
//! Unsupported Vue constructs stay explicit
//! holes beside real fragments. No product route selects this entry point yet.

use alloc::boxed::Box;
use alloc::vec::Vec;
use vize_ir_l1::embed::syntax::{EmbedHole, EmbedSyntax, RetainedExpression};
use vize_ir_l1::embed::{Lang, SourceError};
use vize_ir_l1::markup::{ComponentParse, DirectiveNameError};
use vize_ir_l1::markup::{SurfaceChild, Token};
use vize_ir_l2::artifact::{
    Builder, L2Template, L2TemplateError, L2TemplateParts, RejectedL2Template,
};
use vize_ir_l2::op::{Namespace, Region};
use vize_ir_l2::provenance::ProvenanceRecord;
use vize_shared_lib::diag::{Advisory, Diagnostic, Stage};
use vize_shared_lib::{Allocator, SourceBlock, SourceRoot, Span, String, id::NodeId};

mod construction;
pub(crate) use construction::{ConstructionBody, ConstructionFactory};
mod pending;
pub(crate) use pending::{NativeObservations, PendingNativeComponent};
pub use pending::{NativeVueConstructionError, NativeVueProduced, RejectedNativeVueComponent};
#[cfg(test)]
pub(crate) use pending::{Point, Probe};
mod block;
pub use block::{NativeComponent, NativeProduced, RejectedNativeComponent};
mod element;
mod expression;
mod pattern;
pub(crate) mod text;
pub use expression::{NativeExpressionError, retain_expression_in};

/// An unsupported or recovered source construct, never a legacy fallback.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NativeHoleKind {
    Surface(vize_shared_lib::ErrorCode),
    MissingMarkup,
    UnexpectedMarkup,
    UnsupportedTag,
    Directive,
    DirectiveSyntax,
    DirectiveAdmission(DirectiveNameError),
    PreCarrier,
    Embed(EmbedHole),
    Source(SourceError),
    ExpressionCoordinates(vize_ir_l2::expr::js::JsCoordinateError),
    /// Vue's simple-identifier spelling for outer NBSP/BOM is not admitted yet.
    InterpolationIdentifierTrivia,
    Construction(L2TemplateError),
}

/// Source evidence for a construct this bounded native producer cannot admit.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NativeHole {
    pub span: Span,
    pub kind: NativeHoleKind,
}

/// Complete original syntax observations, keyed by their produced L2 node.
#[derive(Debug)]
pub struct NativeEmbed<'a> {
    pub node: Option<NodeId>,
    pub syntax: RetainedExpression<'a>,
}

/// A real canonical fragment artifact with explicit native incompleteness.
#[derive(Debug)]
pub struct NativeLowered<'a> {
    pub artifact: L2Template<'a>,
    pub holes: Vec<NativeHole>,
    pub diagnostics: Vec<Diagnostic>,
    /// The original native carrier, including all errors and admission facts.
    pub component: ComponentParse<'a>,
    pub embeds: Vec<NativeEmbed<'a>>,
    /// Retain the original owning observations even on an unexpected shape.
    pub rejected_syntax: Vec<EmbedSyntax<'a>>,
}

impl NativeLowered<'_> {
    /// Completeness for this bounded preserve-whitespace contract only.
    #[must_use]
    pub fn is_supported(&self) -> bool {
        self.holes.is_empty()
    }
}

/// Use the actual native L1 Component parser, then construct canonical nodes.
///
/// The caller supplies JS/TS; file language selection remains unfinished.
/// Remaining directive/scope/control-flow semantics, Vue-special carriers, recovered
/// missing owners, condense whitespace and product integration remain holes
/// or later contracts. L1 comments and full parser diagnostics stay retained.
pub fn lower_component_native<'a>(
    allocator: &'a Allocator,
    source: &'a str,
    lang: Lang,
) -> Result<NativeLowered<'a>, RejectedL2Template<'a>> {
    let mut builder = Builder::new(allocator, source)
        .map_err(|error| empty_rejection(allocator, source, error))?;
    let block = SourceRoot::new(source)
        .map_err(|_| empty_rejection(allocator, source, L2TemplateError::SourceLimit))?
        .whole_block();
    let component = NativeComponent::parse_in(allocator, block)
        .map_err(|_| empty_rejection(allocator, source, L2TemplateError::SourceLimit))?;
    let produced = component
        .construct_in(&mut builder.region(), lang)
        .map_err(|_| empty_rejection(allocator, source, L2TemplateError::SourceLimit))?;
    Ok(NativeLowered {
        artifact: builder.finish()?,
        holes: produced.holes,
        diagnostics: produced.diagnostics,
        component: produced.component.into_carrier(),
        embeds: produced.embeds,
        rejected_syntax: produced.rejected_syntax,
    })
}

fn empty_rejection<'a>(
    allocator: &'a Allocator,
    source: &'a str,
    error: L2TemplateError,
) -> RejectedL2Template<'a> {
    RejectedL2Template {
        error,
        parts: Box::new(L2TemplateParts::new(
            source,
            Region {
                ops: vize_shared_lib::Vec::new_in(&allocator),
            },
        )),
    }
}

struct Context<'component, 'a> {
    #[cfg(feature = "component-text-condense")]
    text_lane: Option<crate::lower::TextLane>,
    allocator: &'a Allocator,
    component: block::ComponentInput<'component, 'a>,
    lang: Lang,
    holes: &'component mut Vec<NativeHole>,
    diagnostics: &'component mut Vec<Diagnostic>,
    embeds: &'component mut Vec<NativeEmbed<'a>>,
    rejected_syntax: &'component mut Vec<EmbedSyntax<'a>>,
}

impl<'a> Context<'_, 'a> {
    fn children<R: ConstructionFactory<'a>>(
        &mut self,
        region: &mut R,
        children: &[SurfaceChild<'a>],
        parent: (Namespace, Option<&'a str>),
    ) {
        vize_shared_lib::ensure_sufficient_stack(|| {
            #[cfg(feature = "component-text-condense")]
            let mut positions = 0..children.len();
            for child in children {
                #[cfg(feature = "component-text-condense")]
                if self.component_text_at(region, child, children, positions.next()) {
                    continue;
                }
                match child {
                    SurfaceChild::Element(element) => self.element(region, element, parent),
                    SurfaceChild::Interpolation(interpolation) => {
                        self.interpolation(region, interpolation)
                    }
                    SurfaceChild::Text(token) => self.text(region, token),
                    SurfaceChild::Comment(token) => self.comment(region, token),
                    SurfaceChild::Cdata(token)
                    | SurfaceChild::ProcessingInstruction(token)
                    | SurfaceChild::Unexpected(token) => self.hole(
                        region,
                        NativeHoleKind::UnexpectedMarkup,
                        self.token_span(token),
                    ),
                }
            }
        });
    }

    fn record<R: ConstructionFactory<'a>>(
        &mut self,
        region: &mut R,
        rule: &'static str,
        node: Option<NodeId>,
        span: Span,
        after: &'static str,
    ) {
        let before = self
            .block()
            .root_source()
            .get(span.start as usize..span.end as usize)
            .unwrap_or("");
        if let Err(error) = region.record(ProvenanceRecord {
            rule: String::from(rule),
            node,
            before: String::from(before),
            after: String::from(after),
            span,
        }) {
            self.holes.push(NativeHole {
                span,
                kind: NativeHoleKind::Construction(error),
            });
        }
    }

    fn hole<R: ConstructionFactory<'a>>(
        &mut self,
        region: &mut R,
        kind: NativeHoleKind,
        span: Span,
    ) {
        self.holes.push(NativeHole { span, kind });
        self.diagnostics.push(Diagnostic::new(
            Advisory::Warning,
            Stage::Semantic,
            span,
            String::from(
                "This construct is not supported by the current native Component lowering.",
            ),
        ));
        self.record(region, "native.unsupported", None, span, "");
    }

    fn produced<R: ConstructionFactory<'a>>(
        &mut self,
        region: &mut R,
        result: Result<NodeId, L2TemplateError>,
        rule: &'static str,
        span: Span,
        after: &'static str,
    ) -> Option<NodeId> {
        match result {
            Ok(node) => {
                self.record(region, rule, Some(node), span, after);
                Some(node)
            }
            Err(error) => {
                self.hole(region, NativeHoleKind::Construction(error), span);
                None
            }
        }
    }

    fn block(&self) -> SourceBlock<'a> {
        self.component.block()
    }

    fn token_span(&self, token: &Token<'_>) -> Span {
        self.block().span_of(token.text).unwrap_or(Span::new(0, 0))
    }
}

#[cfg(test)]
mod tests;
