//! Closed semantic construction; raw parts never restore text completeness.

use alloc::{boxed::Box, vec::Vec};
use core::ptr::NonNull;
use vize_l0::{Allocator, Span, id::NodeId, js_string::JsStringValue};

use super::{Builder, L2TemplateError, Owner};
use crate::artifact::{L2Template, L2TemplateParts};
use crate::expr::ExprRef;
use crate::op::{Attribute, ComponentOp, ElementOp, Namespace, Op};

/// A failed semantic producer never publishes an identity-text certificate.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TextBuildError {
    Tree(L2TemplateError),
    MissingClosedHeader { node: NodeId },
    MissingAttribute { node: NodeId, slot: usize },
    InterruptedObservation { node: NodeId },
}

/// The actual partial tree is retained, without any complete text capability.
#[derive(Debug)]
pub struct RejectedTextTemplate<'a> {
    pub error: TextBuildError,
    pub parts: Box<L2TemplateParts<'a>>,
}

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum TextField {
    Name,
    Value,
}

struct ChangedText<'a> {
    attribute: NonNull<Attribute<'a>>,
    field: TextField,
    value: JsStringValue<'a>,
}

struct StagedText<'a> {
    slot: usize,
    field: TextField,
    value: JsStringValue<'a>,
}

#[derive(Default)]
struct TextLedger<'a> {
    changed: Vec<ChangedText<'a>>,
    poison: Option<TextBuildError>,
}

impl TextLedger<'_> {
    fn record<T>(&mut self, result: Result<T, TextBuildError>) -> Result<T, TextBuildError> {
        if let Err(error) = result {
            self.poison.get_or_insert(error);
        }
        result
    }
}

/// Unbound producer assertions. No raw attribute/vector insertion is exposed.
///
/// Each slot explicitly supplies semantic name/value code units, even when
/// they equal raw storage. The convenience pushes assert an identity name.
/// This alone does not confer original-source authority.
/// There is no raw-header bypass:
///
/// ```compile_fail
/// use vize_l0::{Allocator, Span, Vec};
/// use vize_l2::{attribute_text::SemanticBuilder, op::{Attribute, Namespace}};
/// let arena = Allocator::new();
/// let mut builder = SemanticBuilder::new(&arena, "").unwrap();
/// let raw = Vec::<Attribute<'_>>::new_in(&&arena);
/// builder.region().element("x", Namespace::Html, raw, Span::new(0, 0), |_, _| {});
/// ```
pub struct PreparedTextAttributes<'a> {
    raw: vize_l0::Vec<'a, Attribute<'a>>,
    changed: Vec<StagedText<'a>>,
}

impl<'a> PreparedTextAttributes<'a> {
    /// An actual bare boolean attribute, with no text value.
    pub fn boolean(&mut self, name: &'a str, span: Span) {
        self.boolean_named(name, JsStringValue::Utf8(name), span);
    }

    /// Preserve the raw name and explicitly supply its semantic code units.
    pub fn boolean_named(&mut self, raw_name: &'a str, name: JsStringValue<'a>, span: Span) {
        self.stage_name(raw_name, name);
        self.raw.push(Attribute {
            name: raw_name,
            value: None,
            span,
        });
    }

    /// Preserve raw storage and separately assert the semantic text value.
    pub fn text(&mut self, name: &'a str, raw: &'a str, cooked: JsStringValue<'a>, span: Span) {
        self.text_named(name, JsStringValue::Utf8(name), raw, cooked, span);
    }

    /// Each name/value role is asserted before its actual header is closed.
    pub fn text_named(
        &mut self,
        raw_name: &'a str,
        name: JsStringValue<'a>,
        raw: &'a str,
        cooked: JsStringValue<'a>,
        span: Span,
    ) {
        self.stage_name(raw_name, name);
        if cooked != JsStringValue::Utf8(raw) {
            self.changed.push(StagedText {
                slot: self.raw.len(),
                field: TextField::Value,
                value: cooked,
            });
        }
        self.raw.push(Attribute {
            name: raw_name,
            value: Some(raw),
            span,
        });
    }

    fn stage_name(&mut self, raw: &'a str, name: JsStringValue<'a>) {
        if name != JsStringValue::Utf8(raw) {
            self.changed.push(StagedText {
                slot: self.raw.len(),
                field: TextField::Name,
                value: name,
            });
        }
    }
}

/// Only this private owning pair authorizes absent override rows as identity.
///
/// It has no constructor from an ordinary artifact, parts, component or root.
/// Checking arbitrary parts cannot reconstruct semantic custody:
///
/// ```compile_fail
/// use vize_l0::Allocator;
/// use vize_l2::{artifact::L2Template, attribute_text::SemanticBuilder};
/// let arena = Allocator::new();
/// let complete = SemanticBuilder::new(&arena, "").unwrap().finish().unwrap();
/// let ordinary = L2Template::try_new(complete.into_parts()).unwrap();
/// ordinary.view();
/// ```
///
/// The immutable compatibility borrow cannot mutate a certified root:
///
/// ```compile_fail
/// use vize_l0::Allocator;
/// use vize_l2::attribute_text::SemanticBuilder;
/// let arena = Allocator::new();
/// let complete = SemanticBuilder::new(&arena, "").unwrap().finish().unwrap();
/// complete.template().root().ops.clear();
/// ```
pub struct CompleteTextTemplate<'a> {
    template: L2Template<'a>,
    changed: Vec<ChangedText<'a>>,
}

impl core::fmt::Debug for CompleteTextTemplate<'_> {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        f.debug_struct("CompleteTextTemplate")
            .field("template", &self.template)
            .field("changed_text_slots", &self.changed.len())
            .finish()
    }
}

impl<'a> CompleteTextTemplate<'a> {
    /// A read-only compatibility borrow cannot change the tree or side tables.
    pub fn template(&self) -> &L2Template<'a> {
        &self.template
    }

    /// Mutable conversion consumes and drops all semantic text proof/payload.
    /// An actual borrowed slot cannot survive that conversion:
    ///
    /// ```compile_fail
    /// use vize_l0::{Allocator, Span};
    /// use vize_l2::{attribute_text::SemanticBuilder, op::Namespace};
    /// let arena = Allocator::new();
    /// let mut builder = SemanticBuilder::new(&arena, "").unwrap();
    /// let mut attrs = builder.attributes();
    /// attrs.boolean("hidden", Span::new(0, 0));
    /// builder.region().element("x", Namespace::Html, attrs, Span::new(0, 0), |_, _| {}).unwrap();
    /// let complete = builder.finish().unwrap();
    /// let slot = complete.view().region().ops().next().unwrap().header().unwrap().attributes().next().unwrap();
    /// let parts = complete.into_parts();
    /// slot.value();
    /// ```
    ///
    /// Replacing an owner also cannot keep the old borrowed capability alive:
    ///
    /// ```compile_fail
    /// use vize_l0::{Allocator, Span};
    /// use vize_l2::{attribute_text::SemanticBuilder, op::Namespace};
    /// let arena = Allocator::new();
    /// let mut builder = SemanticBuilder::new(&arena, "").unwrap();
    /// let mut attrs = builder.attributes();
    /// attrs.boolean("hidden", Span::new(0, 0));
    /// builder.region().element("x", Namespace::Html, attrs, Span::new(0, 0), |_, _| {}).unwrap();
    /// let mut complete = builder.finish().unwrap();
    /// let slot = complete.view().region().ops().next().unwrap().header().unwrap().attributes().next().unwrap();
    /// complete = SemanticBuilder::new(&arena, "").unwrap().finish().unwrap();
    /// slot.value();
    /// ```
    pub fn into_parts(self) -> L2TemplateParts<'a> {
        self.template.into_parts()
    }

    // Presence only: identity is exposed solely by an authenticated TextSlot.
    pub(crate) fn changed_value(&self, attribute: &Attribute<'a>) -> Option<JsStringValue<'a>> {
        self.changed_field(attribute, TextField::Value)
    }

    pub(crate) fn changed_name(&self, attribute: &Attribute<'a>) -> Option<JsStringValue<'a>> {
        self.changed_field(attribute, TextField::Name)
    }

    fn changed_field(
        &self,
        attribute: &Attribute<'a>,
        field: TextField,
    ) -> Option<JsStringValue<'a>> {
        let key = (NonNull::from(attribute), field);
        self.changed
            .binary_search_by_key(&key, |row| (row.attribute, row.field))
            .ok()
            .and_then(|index| self.changed.get(index))
            .map(|row| row.value)
    }
}

/// A separate closed facade; ordinary Builder has no text ledger overhead.
/// Arbitrary producer output is never an accepted finish input:
///
/// ```compile_fail
/// use vize_l0::{Allocator, Vec};
/// use vize_l2::{artifact::L2TemplateParts, attribute_text::SemanticBuilder, op::Region};
/// let arena = Allocator::new();
/// let parts: L2TemplateParts<'_> = L2TemplateParts::new("", Region { ops: Vec::new_in(&&arena) });
/// SemanticBuilder::new(&arena, "").unwrap().finish(parts);
/// ```
pub struct SemanticBuilder<'a> {
    inner: Builder<'a>,
    text: TextLedger<'a>,
}

impl<'a> SemanticBuilder<'a> {
    pub fn new(arena: &'a Allocator, source: &'a str) -> Result<Self, L2TemplateError> {
        Ok(Self {
            inner: Builder::new(arena, source)?,
            text: TextLedger::default(),
        })
    }

    pub fn attributes(&self) -> PreparedTextAttributes<'a> {
        PreparedTextAttributes {
            raw: vize_l0::Vec::new_in(&self.inner.allocator),
            changed: Vec::new(),
        }
    }

    /// Lends no ordinary RegionBuilder, Builder, raw root, or table insertion.
    pub fn region(&mut self) -> SemanticRegion<'_, 'a> {
        SemanticRegion {
            inner: &mut self.inner,
            text: &mut self.text,
        }
    }

    /// Seals only its own actual construction, without a membership walk.
    pub fn finish(self) -> Result<CompleteTextTemplate<'a>, RejectedTextTemplate<'a>> {
        let Self { inner, mut text } = self;
        match inner.finish() {
            Ok(template) => {
                if let Some(error) = text.poison {
                    return Err(RejectedTextTemplate {
                        error,
                        parts: Box::new(template.into_parts()),
                    });
                }
                text.changed
                    .sort_unstable_by_key(|row| (row.attribute, row.field));
                Ok(CompleteTextTemplate {
                    template,
                    changed: text.changed,
                })
            }
            Err(rejected) => Err(RejectedTextTemplate {
                error: text.poison.unwrap_or(TextBuildError::Tree(rejected.error)),
                parts: rejected.parts,
            }),
        }
    }
}

/// Actual child construction scope, whose state cannot be replaced or finished.
pub struct SemanticRegion<'s, 'a> {
    inner: &'s mut Builder<'a>,
    text: &'s mut TextLedger<'a>,
}

#[derive(Clone, Copy)]
enum HeaderKind<'a> {
    Element(&'a str, Namespace),
    Component(&'a str),
}

#[derive(Clone, Copy)]
enum ClosedTextOwner<'s, 'a> {
    Element(&'s ElementOp<'a>),
    Component(&'s ComponentOp<'a>),
}

/// A scoped observation of the actual header immediately after normal close.
///
/// This supplies current immutable storage only. It grants no complete text,
/// original-source, native, or projection capability. A source factory must
/// independently retain its own source cursor to record source-facing facts.
/// A foreign header cannot be wrapped in an observation:
///
/// ```compile_fail
/// use vize_l2::attribute_text::ClosedTextHeader;
/// let observation = ClosedTextHeader { actual: todo!() };
/// ```
pub struct ClosedTextHeader<'s, 'a> {
    actual: ClosedTextOwner<'s, 'a>,
}

impl<'s, 'a> ClosedTextHeader<'s, 'a> {
    pub fn element(&self) -> Option<&'s ElementOp<'a>> {
        match self.actual {
            ClosedTextOwner::Element(actual) => Some(actual),
            ClosedTextOwner::Component(_) => None,
        }
    }

    pub fn component(&self) -> Option<&'s ComponentOp<'a>> {
        match self.actual {
            ClosedTextOwner::Element(_) => None,
            ClosedTextOwner::Component(actual) => Some(actual),
        }
    }
}

impl<'a> SemanticRegion<'_, 'a> {
    /// A nested header can be prepared without exposing mutable stored slots.
    pub fn attributes(&self) -> PreparedTextAttributes<'a> {
        PreparedTextAttributes {
            raw: vize_l0::Vec::new_in(&self.inner.allocator),
            changed: Vec::new(),
        }
    }

    pub fn element(
        &mut self,
        tag: &'a str,
        namespace: Namespace,
        attributes: PreparedTextAttributes<'a>,
        span: Span,
        children: impl FnOnce(&mut SemanticRegion<'_, 'a>, NodeId),
    ) -> Result<NodeId, TextBuildError> {
        self.header(
            HeaderKind::Element(tag, namespace),
            attributes,
            span,
            children,
            |_| {},
        )
    }

    pub fn component(
        &mut self,
        name: &'a str,
        attributes: PreparedTextAttributes<'a>,
        span: Span,
        children: impl FnOnce(&mut SemanticRegion<'_, 'a>, NodeId),
    ) -> Result<NodeId, TextBuildError> {
        self.header(
            HeaderKind::Component(name),
            attributes,
            span,
            children,
            |_| {},
        )
    }

    /// Observe the exact closed owner after all changed rows have been bound.
    /// An observation cannot mutate that owner:
    ///
    /// ```compile_fail
    /// use vize_l0::{Allocator, Span};
    /// use vize_l2::attribute_text::SemanticBuilder;
    /// use vize_l2::op::Namespace;
    /// let arena = Allocator::new();
    /// let mut builder = SemanticBuilder::new(&arena, "").unwrap();
    /// let attrs = builder.attributes();
    /// builder.region().element_observed("x", Namespace::Html, attrs,
    ///     Span::new(0, 0), |_, _| {}, |closed| {
    ///         closed.element().unwrap().attributes.clear();
    ///     }).unwrap();
    /// ```
    ///
    /// The closed owner borrow also cannot escape this callback into finish:
    ///
    /// ```compile_fail
    /// use vize_l0::{Allocator, Span};
    /// use vize_l2::attribute_text::SemanticBuilder;
    /// use vize_l2::op::Namespace;
    /// let arena = Allocator::new();
    /// let mut builder = SemanticBuilder::new(&arena, "").unwrap();
    /// let attrs = builder.attributes();
    /// let mut retained = None;
    /// builder.region().element_observed("x", Namespace::Html, attrs,
    ///     Span::new(0, 0), |_, _| {}, |closed| {
    ///         retained = closed.element();
    ///     }).unwrap();
    /// let complete = builder.finish().unwrap();
    /// retained.unwrap().attributes.len();
    /// ```
    pub fn element_observed(
        &mut self,
        tag: &'a str,
        namespace: Namespace,
        attributes: PreparedTextAttributes<'a>,
        span: Span,
        children: impl FnOnce(&mut SemanticRegion<'_, 'a>, NodeId),
        observed: impl FnOnce(ClosedTextHeader<'_, 'a>),
    ) -> Result<NodeId, TextBuildError> {
        self.header(
            HeaderKind::Element(tag, namespace),
            attributes,
            span,
            children,
            observed,
        )
    }

    /// The source observer keeps its own source custody; none is inferred here.
    pub fn component_observed(
        &mut self,
        name: &'a str,
        attributes: PreparedTextAttributes<'a>,
        span: Span,
        children: impl FnOnce(&mut SemanticRegion<'_, 'a>, NodeId),
        observed: impl FnOnce(ClosedTextHeader<'_, 'a>),
    ) -> Result<NodeId, TextBuildError> {
        self.header(
            HeaderKind::Component(name),
            attributes,
            span,
            children,
            observed,
        )
    }

    fn header(
        &mut self,
        kind: HeaderKind<'a>,
        attributes: PreparedTextAttributes<'a>,
        span: Span,
        children: impl FnOnce(&mut SemanticRegion<'_, 'a>, NodeId),
        observed: impl FnOnce(ClosedTextHeader<'_, 'a>),
    ) -> Result<NodeId, TextBuildError> {
        let PreparedTextAttributes { raw, changed } = attributes;
        let id = self.text.record(
            self.inner
                .prepare_owner(&raw, span)
                .map_err(TextBuildError::Tree),
        )?;
        let owner = match kind {
            HeaderKind::Element(tag, namespace) => Owner::Element {
                tag,
                namespace,
                attributes: raw,
            },
            HeaderKind::Component(name) => Owner::Component {
                name,
                attributes: raw,
            },
        };
        let ledger = &mut *self.text;
        let closed = self.inner.children(owner, span, id, |region, node| {
            children(
                &mut SemanticRegion {
                    inner: &mut *region.builder,
                    text: &mut *ledger,
                },
                node,
            );
        });
        self.text.record(closed.map_err(TextBuildError::Tree))?;
        // Normal close appended this exact owner immediately before returning.
        // No public callback or raw mutation occurs between close and this read.
        let current = self
            .inner
            .frames
            .last()
            .map_or(&self.inner.parts.root.ops, |frame| &frame.ops);
        let actual = match (kind, current.last()) {
            (HeaderKind::Element(..), Some(Op::Element(op))) => Some(ClosedTextOwner::Element(op)),
            (HeaderKind::Component(..), Some(Op::Component(op))) => {
                Some(ClosedTextOwner::Component(op))
            }
            _ => None,
        };
        let actual = self
            .text
            .record(actual.ok_or(TextBuildError::MissingClosedHeader { node: id }))?;
        let attributes = match actual {
            ClosedTextOwner::Element(op) => op.attributes.as_slice(),
            ClosedTextOwner::Component(op) => op.attributes.as_slice(),
        };
        for staged in changed {
            let attribute = self.text.record(attributes.get(staged.slot).ok_or(
                TextBuildError::MissingAttribute {
                    node: id,
                    slot: staged.slot,
                },
            ))?;
            self.text.changed.push(ChangedText {
                attribute: NonNull::from(attribute),
                field: staged.field,
                value: staged.value,
            });
        }
        // The ordinary frame is already closed. Keep a caught observer unwind
        // from publishing the root, without adding state to ordinary Builder.
        // No mutable construction state is lent to this scoped observation.
        let previous_poison = self.text.poison;
        self.text
            .poison
            .get_or_insert(TextBuildError::InterruptedObservation { node: id });
        observed(ClosedTextHeader { actual });
        self.text.poison = previous_poison;
        Ok(id)
    }

    pub fn text(&mut self, text: &'a str, span: Span) -> Result<NodeId, TextBuildError> {
        self.text
            .record(self.inner.text(text, span).map_err(TextBuildError::Tree))
    }
    pub fn comment(&mut self, text: &'a str, span: Span) -> Result<NodeId, TextBuildError> {
        self.text
            .record(self.inner.comment(text, span).map_err(TextBuildError::Tree))
    }
    pub fn interpolation(
        &mut self,
        expression: ExprRef<'a>,
        span: Span,
    ) -> Result<NodeId, TextBuildError> {
        self.text.record(
            self.inner
                .interpolation(expression, span)
                .map_err(TextBuildError::Tree),
        )
    }
    pub fn child_value(
        &mut self,
        expression: ExprRef<'a>,
        span: Span,
    ) -> Result<NodeId, TextBuildError> {
        self.text.record(
            self.inner
                .child_value(expression, span)
                .map_err(TextBuildError::Tree),
        )
    }
    pub fn bind(
        &mut self,
        name: &'a str,
        name_span: Span,
        expression: ExprRef<'a>,
        span: Span,
    ) -> Result<NodeId, TextBuildError> {
        self.text.record(
            self.inner
                .bind(name, name_span, expression, span)
                .map_err(TextBuildError::Tree),
        )
    }
    pub fn spread(
        &mut self,
        expression: ExprRef<'a>,
        span: Span,
    ) -> Result<NodeId, TextBuildError> {
        self.text.record(
            self.inner
                .spread(expression, span)
                .map_err(TextBuildError::Tree),
        )
    }
}

#[cfg(test)]
mod tests;
