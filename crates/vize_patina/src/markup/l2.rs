//! The L2 (Disegno) backend of the markup facade (Davinci P4-7a).
//!
//! [`L2Markup`] is a borrowed view over one lowered artifact: the L2 op tree,
//! the lowering-published text-run facts that split a merged run back into
//! its parts ([`TextParts`]), and — for SFC templates — the L1 surface tree,
//! the lossless record surface-shaped queries read instead of re-scanning
//! source: authored opening-tag items L2 consumed or dropped (a `<slot>`
//! outlet's `name`, a `v-if` carrier's static `key`) and the `<template>`
//! carriers L2 unwraps into their `ui.if` / `ui.for` regions.
//!
//! Facade values borrow the op tree or a side-table entry. Merged-run lookup
//! uses one span index of the text side table's page-order ids, built when
//! the view is built, so a walk does not scan that table per interpolation.

use crate::context::TemplateDocumentKind;
use vize_atelier_jsx::SyntaxRoot;
use vize_croquis::drawer::{CompatibilityView, LintTemplate};
use vize_l0::Allocator;
use vize_l0::side_table::SideTable;
use vize_l1::markup::{SurfaceChild, SurfaceError, SurfaceTree};
use vize_l1_to_l2::Lowered;
use vize_l1_to_l2::lower::{
    LegacyCaps, LowerPolicy, TextParts, lower_with_caps_and_comment_policy,
};
use vize_l2::expr::{ExprRef, OpaqueReason};
use vize_l2::op::{Attribute, BindingOp, ComponentOp, ElementOp, Op, Region, SlotOp};
use vize_l2::provenance::ProvenanceSink;
use vize_l2::walk::{PageWalk, visit_nodes};

pub(super) mod binding;
pub(super) mod bound;
pub(super) mod children;
mod original;
pub(super) mod surface;
mod surface_index;
pub(super) mod texts;
pub(super) mod walk;

/// Which input an L2 artifact was lowered from.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum L2Origin {
    /// A Vue template, through the L1→L2 lowering.
    Template,
    /// Markup inside a script module (a JSX/TSX render root, a TSRX region):
    /// no L1 surface, spans absolute in the module source.
    Embedded,
    /// JSX projection whose original syntax requires its source-factory owner.
    ProjectedJsx,
    /// Region produced by the original TSRX source/prepared-module entry.
    Tsrx,
}

/// A borrowed L2 artifact the markup facade views.
#[derive(Clone, Copy)]
pub struct L2Markup<'a> {
    pub(super) root: &'a Region<'a>,
    pub(super) source: &'a str,
    pub(super) op_count: u32,
    origin: L2Origin,
    pub(super) texts: Option<&'a SideTable<TextParts>>,
    /// Span index of [`texts`](Self::texts), one entry per compound run.
    text_index: &'a [texts::TextSpan],
    /// The artifact's compile arena, where a merged run's entity-bearing static
    /// part is decoded on demand (the one L2 decoder, never a second reading).
    allocator: Option<&'a Allocator>,
    pub(super) authored: Option<&'a SurfaceTree<'a>>,
    pub(super) surface: Option<&'a SurfaceTree<'a>>,
    /// Element indexes of [`surface`](Self::surface) and
    /// [`authored`](Self::authored); `None` keeps the root descent.
    surface_index: Option<&'a [surface_index::IndexedElement<'a>]>,
    authored_index: Option<&'a [surface_index::IndexedElement<'a>]>,
    pub(super) jsx_syntax: Option<SyntaxRoot<'a, 'a>>,
}

impl<'a> L2Markup<'a> {
    /// View a lowered Vue template and the L1 tree it was lowered from.
    pub fn from_lowered<P>(lowered: &'a Lowered<'a, P>, surface: &'a SurfaceTree<'a>) -> Self {
        Self {
            root: &lowered.artifact.root,
            source: lowered.artifact.source,
            op_count: lowered.op_count,
            origin: L2Origin::Template,
            texts: Some(&lowered.artifact.texts),
            text_index: texts::index(lowered.allocator, &lowered.artifact.texts),
            allocator: Some(lowered.allocator),
            surface: Some(surface),
            authored: None,
            surface_index: surface_index::build(lowered.allocator, surface),
            authored_index: None,
            jsx_syntax: None,
        }
    }

    /// View a sealed L2 artifact of markup embedded in a script module (a
    /// TSRX region). Like a JSX root it has no L1 surface; spans address the
    /// whole module source.
    pub fn from_artifact(artifact: &'a vize_l2::artifact::L2Template<'a>) -> Self {
        Self {
            root: artifact.root(),
            source: artifact.source(),
            op_count: artifact.node_count(),
            origin: L2Origin::Embedded,
            texts: None,
            text_index: texts::EMPTY,
            allocator: None,
            surface: None,
            authored: None,
            surface_index: None,
            authored_index: None,
            jsx_syntax: None,
        }
    }

    /// Whether the artifact was lowered from a Vue template.
    pub const fn is_template(&self) -> bool {
        matches!(self.origin, L2Origin::Template)
    }

    /// Number of ops the artifact numbers in page order.
    pub const fn op_count(&self) -> u32 {
        self.op_count
    }

    /// The recorded parts of a merged text/interpolation run.
    ///
    /// The side table is keyed by the compound op's page-order id. The view
    /// resolves that id through the span index built in [`Self::from_lowered`].
    pub(super) fn text_parts(&self, span: vize_l0::Span) -> Option<&'a TextParts> {
        let texts = self.texts?;
        texts::lookup(self.text_index, texts, span)
    }

    /// A merged run's static part as rendered text: the recorded part text,
    /// entity-decoded with the L2 decoder when it carries an entity.
    pub(super) fn static_part_text(&self, text: &'a str) -> &'a str {
        match self.allocator {
            Some(allocator) if text.contains('&') => allocator
                .alloc_str(vize_l4::targets::dom::artifact::decode_html_entities(text).as_str()),
            _ => text,
        }
    }

    pub(super) fn decodes_attribute_values(&self) -> bool {
        self.allocator.is_some()
    }

    /// An authored static attribute value as the template parser presents
    /// it: entity-decoded with the tokenizer's attribute-context rules.
    pub(super) fn decode_attribute(&self, value: &'a str) -> &'a str {
        match self.allocator {
            Some(allocator) if value.contains('&') => allocator.alloc_str(
                vize_l4::targets::dom::artifact::decode_html_attribute_entities(value).as_str(),
            ),
            _ => value,
        }
    }

    pub(super) fn frozen_attribute_name(&self, name: &'a str) -> &'a str {
        match self.allocator {
            Some(allocator) => vize_l1_to_l2::lower::frozen_attribute_name(allocator, name),
            None => name,
        }
    }

    /// The range a template reports an element at: its opening tag (the
    /// Relief parse records element locations as opening tags, and the lint
    /// lane's diagnostics address them). JSX projections keep the op span,
    /// which is the lowered root's own location.
    pub(super) fn open_tag_range(&self, span: vize_l0::Span) -> crate::ir::ByteRange {
        self.element_open_tag_range(span, self.surface_element_at(span.start))
    }

    /// [`open_tag_range`](Self::open_tag_range) for a caller that already
    /// holds the surface element at `span.start`.
    pub(super) fn element_open_tag_range(
        &self,
        span: vize_l0::Span,
        element: Option<&'a vize_l1::markup::Element<'a>>,
    ) -> crate::ir::ByteRange {
        let Some(element) = element else {
            return super::l2_range(span);
        };
        let gt = element.open.gt.text;
        let end = surface::offset_in(self.source, gt) + gt.len() as u32;
        crate::ir::ByteRange::new(span.start, end)
    }

    /// The range of a scope: from its first carrier's start to the end of its
    /// last carrier's reported range.
    pub(super) fn scope_range(
        &self,
        span: vize_l0::Span,
        last_carrier: vize_l0::Span,
    ) -> crate::ir::ByteRange {
        if self.surface.is_none() {
            return super::l2_range(span);
        }
        crate::ir::ByteRange::new(span.start, self.open_tag_range(last_carrier).end)
    }

    /// The authored `<template>` carrier a `ui.if` branch or `ui.for` region
    /// was unwrapped from: present when the region is not exactly the one
    /// element op the scope's span covers and L1 records an element there.
    pub(super) fn unwrapped_carrier(
        &self,
        span: vize_l0::Span,
        region: &'a [Op<'a>],
    ) -> Option<&'a vize_l1::markup::Element<'a>> {
        if let [op] = region
            && L2ElementOp::from_op(op).is_some_and(|element| element.span() == span)
        {
            return None;
        }
        if let [Op::For(for_op)] = region
            && for_op.span == span
        {
            return None;
        }
        if let [Op::OriginalFor(for_op)] = region
            && for_op.span == span
        {
            return None;
        }
        self.surface_element_at(span.start)
    }
}

/// An owned L1 parse plus its comment-preserving L2 lowering, for callers that
/// start from template source.
pub struct LintL2Template<'a, P> {
    tree: SurfaceTree<'a>,
    authored: Option<SurfaceTree<'a>>,
    errors: vize_l0::Vec<'a, SurfaceError>,
    lowered: Lowered<'a, P>,
    view: Option<CompatibilityView<'a>>,
}

impl<'a, P: ProvenanceSink + Default> LintL2Template<'a, P> {
    /// Parse `source` into L1 and lower it into L2, keeping authored comments
    /// as `ui.comment` ops (the child list the lint parser sees).
    pub fn lower(allocator: &'a Allocator, source: &'a str) -> Self {
        Self::lower_for(allocator, source, TemplateDocumentKind::VueTemplate)
    }

    /// [`Self::lower`] for a template the browser parses as HTML first
    /// (standalone HTML): its diagnostics also report foster parenting, and
    /// rows and cells written directly in a `<table>` gain the `tbody`/`tr`
    /// owners that parser inserts.
    pub fn lower_in_dom(allocator: &'a Allocator, source: &'a str) -> Self {
        Self::lower_for(allocator, source, TemplateDocumentKind::StandaloneHtml)
    }

    /// A standalone HTML document is parsed by the browser before Vue reads
    /// it, so its tables foster misplaced content and carry the parser's
    /// implied owners; a Vue template keeps authored rows.
    pub(crate) fn lower_for(
        allocator: &'a Allocator,
        source: &'a str,
        kind: TemplateDocumentKind,
    ) -> Self {
        let ((tree, authored, errors), policy) = match kind {
            TemplateDocumentKind::StandaloneHtml => (
                vize_l1::markup::parse_in_dom_with_authored_diagnostics(allocator, source),
                LowerPolicy::lint().with_implied_table_sections(),
            ),
            TemplateDocumentKind::VueTemplate => (
                vize_l1::markup::parse_with_authored_diagnostics(allocator, source),
                LowerPolicy::lint(),
            ),
        };
        let lowered = lower_with_caps_and_comment_policy(
            allocator,
            &tree,
            &errors,
            LegacyCaps::VUE3,
            policy,
            &[],
            None,
        );
        Self {
            tree,
            authored,
            errors,
            lowered,
            view: None,
        }
    }

    /// The borrowed facade view of this artifact.
    pub fn markup(&self) -> L2Markup<'_> {
        L2Markup::from_lowered(&self.lowered, &self.tree)
            .with_authored(self.authored.as_ref().unwrap_or(&self.tree))
    }

    /// The tokenizer errors the L1 parse reported.
    pub fn surface_errors(&self) -> &[SurfaceError] {
        &self.errors
    }

    /// Visit every authored expression that the existing L1 -> L2 admission
    /// rejected. This reads the retained expression payloads; it never parses
    /// template text a second time.
    pub fn for_each_invalid_expression(&self, mut visit: impl FnMut(vize_l0::Span, OpaqueReason)) {
        let mut inspect = |expression: ExprRef<'a>| {
            if let ExprRef::Opaque(opaque) = expression
                && matches!(
                    opaque.reason,
                    OpaqueReason::ParseRejected | OpaqueReason::NestingRefused
                )
            {
                visit(opaque.span, opaque.reason);
            }
        };
        let mut walk = PageWalk::new();
        let visited = visit_nodes(
            &mut walk,
            &self.lowered.artifact.root.ops,
            &mut |_, node| node.for_each_expression(&mut inspect),
        );
        debug_assert!(
            visited.is_ok(),
            "lowered template exceeds the L2 node limit"
        );
        for expression in &self.lowered.consumed_expressions {
            inspect(*expression);
        }
    }

    /// Whether an expression-shaped refusal belongs to Vue's declaration
    /// grammar rather than to a JavaScript expression. `v-for` aliases and
    /// slot props are binding patterns; feeding either whole value to an
    /// expression parser would manufacture `parser/template` errors for
    /// valid Vue syntax such as destructuring defaults.
    pub fn is_vue_binding_pattern_span(&self, span: vize_l0::Span) -> bool {
        fn in_children(source: &str, children: &[SurfaceChild<'_>], span: vize_l0::Span) -> bool {
            for child in children {
                let SurfaceChild::Element(element) = child else {
                    continue;
                };
                for attribute in &element.open.attrs {
                    let Some(directive) = surface::SurfaceDirective::parse(attribute.name.text)
                    else {
                        continue;
                    };
                    let Some(value) = attribute.value.as_ref() else {
                        continue;
                    };
                    let binding_end = match directive.name {
                        "slot" => surface::offset_in(source, value.content.text)
                            .saturating_add(value.content.text.len() as u32),
                        "for" => {
                            let Some((_, iterable)) =
                                vize_l1_to_l2::lower::split_v_for_value(value.content.text)
                            else {
                                continue;
                            };
                            surface::offset_in(source, iterable)
                        }
                        _ => continue,
                    };
                    let binding_start = surface::offset_in(source, value.content.text);
                    if binding_start <= span.start && span.end <= binding_end {
                        return true;
                    }
                }
                if in_children(source, &element.children, span) {
                    return true;
                }
            }
            false
        }

        in_children(self.tree.source, &self.tree.children, span)
    }

    /// Visit every authored expression range retained by lowering.
    pub fn for_each_expression_span(&self, mut visit: impl FnMut(vize_l0::Span)) {
        let mut inspect = |expression: ExprRef<'a>| visit(expression.span());
        let mut walk = PageWalk::new();
        let visited = visit_nodes(
            &mut walk,
            &self.lowered.artifact.root.ops,
            &mut |_, node| node.for_each_expression(&mut inspect),
        );
        debug_assert!(
            visited.is_ok(),
            "lowered template exceeds the L2 node limit"
        );
        for expression in &self.lowered.consumed_expressions {
            inspect(*expression);
        }
    }

    /// The lowered artifact.
    pub fn lowered(&self) -> &Lowered<'a, P> {
        &self.lowered
    }

    /// The L1 surface tree the artifact was lowered from.
    pub fn surface(&self) -> &SurfaceTree<'a> {
        &self.tree
    }

    /// Build the compatibility view every later [`Self::lint_template`] lends,
    /// for callers that read it more than once.
    pub(crate) fn build_compatibility_view(&mut self) {
        self.view = Some(CompatibilityView::new(self.lint_template()));
    }

    /// Borrow the complete neutral view needed by Croquis lint projection.
    #[inline]
    pub(crate) fn lint_template(&self) -> LintTemplate<'_, 'a> {
        LintTemplate::new(
            &self.tree,
            self.lowered.allocator,
            &self.lowered.artifact.root,
        )
        .with_lowering_facts(
            &self.lowered.consumed_expressions,
            self.lowered.caps.scoped_slot_attrs,
        )
        .with_view(self.view.as_ref())
    }
}

/// The element-shaped L2 ops the facade presents as a [`super::MarkupElement`].
#[derive(Clone, Copy)]
pub(super) enum L2ElementOp<'a> {
    Element(&'a ElementOp<'a>),
    Component(&'a ComponentOp<'a>),
    Slot(&'a SlotOp<'a>),
}

impl<'a> L2ElementOp<'a> {
    pub(super) fn from_op(op: &'a Op<'a>) -> Option<Self> {
        match op {
            Op::Element(element) => Some(Self::Element(element)),
            Op::Component(component) => Some(Self::Component(component)),
            Op::Slot(slot) => Some(Self::Slot(slot)),
            Op::Text(_)
            | Op::Interpolation(_)
            | Op::ChildValue(_)
            | Op::Comment(_)
            | Op::If(_)
            | Op::And(_)
            | Op::For(_)
            | Op::OriginalFor(_) => None,
        }
    }

    pub(super) fn tag(self) -> &'a str {
        match self {
            Self::Element(element) => element.tag,
            Self::Component(component) => component.name,
            Self::Slot(_) => "slot",
        }
    }

    pub(super) fn span(self) -> vize_l0::Span {
        match self {
            Self::Element(element) => element.span,
            Self::Component(component) => component.span,
            Self::Slot(slot) => slot.span,
        }
    }

    pub(super) fn attributes(self) -> &'a [Attribute<'a>] {
        match self {
            Self::Element(element) => &element.attributes,
            Self::Component(component) => &component.attributes,
            Self::Slot(slot) => &slot.attributes,
        }
    }

    pub(super) fn bindings(self) -> &'a [BindingOp<'a>] {
        match self {
            Self::Element(element) => &element.bindings,
            Self::Component(component) => &component.bindings,
            Self::Slot(slot) => &slot.bindings,
        }
    }

    pub(super) fn children(self) -> &'a [Op<'a>] {
        match self {
            Self::Element(element) => &element.children.ops,
            Self::Component(component) => &component.children.ops,
            Self::Slot(slot) => &slot.fallback.ops,
        }
    }

    /// Whether the op is an owner the lowering synthesized rather than one the
    /// author wrote: the implicit `tbody` / `tr` table owners HTML tree
    /// construction inserts (the Relief parse inserts them too). In a
    /// template an authored tag is always a slice of the lowered source; a
    /// synthesized one is a static literal. (JSX projections synthesize
    /// nothing.)
    pub(super) fn is_synthesized(self, doc: &L2Markup<'_>) -> bool {
        let Self::Element(element) = self else {
            return false;
        };
        if !doc.is_template() {
            return false;
        }
        let tag = element.tag.as_ptr() as usize;
        let source = doc.source;
        let start = source.as_ptr() as usize;
        tag < start || tag > start + source.len()
    }
}
