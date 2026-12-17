//! The plugin document: one SFC template lowered to L2 and flattened into
//! page-order node records (P4-16 spike).
//!
//! Every op line of the L2 page — ops and attached bindings — becomes one
//! [`PluginNode`] whose `id` is its L2 `NodeId` (dense page order,
//! `folio-format.md` "Node numbering"), so a JS report names a node the way
//! the L2 side tables key it. The records are owned: the document outlives
//! the lowering arena, which both crossing shapes the spike measures need
//! (a serialized batch and a proxy handle).

#![expect(
    clippy::disallowed_types,
    reason = "N-API values cross the boundary as std `String`s"
)]
#![expect(
    clippy::disallowed_methods,
    reason = "N-API values cross the boundary as std `String`s"
)]

use serde::Serialize;
// The compiler's descriptor: `<script vapor>` is the setup block there.
use vize_atelier_sfc::parse_sfc;
use vize_croquis::sfc::SfcParseOptions;
use vize_l0::side_table::SideTable;
use vize_l0::{Allocator, SourceRoot, Span};
use vize_l1_to_l2::lower_source_block;
use vize_l2::analysis::text_facts::TextParts;
use vize_l2::expr::{ExprRef, OpaqueReason};
use vize_l2::op::{BindingOp, DynamicName, Op, Region};

use super::error::HostError;

mod projections;
pub(super) use projections::Projections;

/// One L2 op line.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PluginNode {
    /// The L2 `NodeId` (page order).
    pub id: u32,
    /// The owning op (a binding's element, a region's op).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent: Option<u32>,
    /// The L2 mnemonic (`ui.element`, `ui.for`, `ui.bind`, ...).
    pub kind: &'static str,
    /// File-absolute byte range. Host-side only: reports anchor on it, so
    /// it never crosses (a plugin cannot report a range the file lacks).
    #[serde(skip)]
    pub start: u32,
    /// File-absolute exclusive end of the range.
    #[serde(skip)]
    pub end: u32,
    /// Tag, component or static binding name.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// Expression or text: a binding's value, a handler, an interpolation,
    /// a `ui.for` source, text content.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value: Option<String>,
    /// Cooked value of a script call's first literal argument (v2 only).
    #[serde(skip)]
    pub first_string_argument: Option<Box<str>>,
    /// Static attributes, as authored.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub attrs: Vec<(String, Option<String>)>,
    /// Authored attribute ranges in `attrs` order. Host-side only.
    #[serde(skip)]
    pub attribute_spans: Vec<Span>,
    /// A `ui.for`'s alias positions.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub alias: Option<ForAlias>,
    /// A `vue.directive`'s modifiers, as authored. Host-side only, so the
    /// frozen batch packets are unchanged.
    #[serde(skip)]
    pub modifiers: Vec<String>,
    /// A single-mustache `ui.interpolation`'s trimmed expression range.
    /// Host-side only; merged runs keep their parts in the document.
    #[serde(skip)]
    pub expression_span: Option<Span>,
    /// Where `value` was authored, when it is a source slice. Host-side
    /// only: a report's `range` indexes into `value` and maps through it.
    #[serde(skip)]
    pub value_span: Option<Span>,
}

impl PluginNode {
    /// Resolve a report target using the host's authored node/attribute geometry.
    pub fn report_span(&self, attribute: Option<&str>) -> Option<Span> {
        match attribute {
            None => Some(Span::new(self.start, self.end)),
            Some(name) => self
                .attrs
                .iter()
                .zip(&self.attribute_spans)
                .find_map(|((key, _), span)| (key == name).then_some(*span)),
        }
    }
}

/// The authored text of a `ui.for`'s three alias positions.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ForAlias {
    /// The item alias.
    pub value: String,
    /// The second alias (Vue's key position).
    pub key: Option<String>,
    /// The third alias (the index position).
    pub index: Option<String>,
}

/// One SFC's template as page-order node records plus the scope names the
/// lowering attached.
#[derive(Debug)]
pub struct PluginDocument {
    /// The file name reports and keys use.
    pub filename: String,
    /// The authored SFC source.
    pub source: String,
    /// Lazily computed production (Croquis) analysis.
    pub production: super::production::ProductionDocument,
    /// Page-order L2 records.
    pub nodes: Vec<PluginNode>,
    /// `lowered.artifact.scopes` names per binding-introducing op, in id order.
    pub scopes: Vec<(u32, Vec<String>)>,
    /// The recorded parts of every merged text/interpolation run, keyed by
    /// its `ui.interpolation` record (moved from the L2 artifact).
    pub texts: SideTable<TextParts>,
}

impl PluginDocument {
    /// Split `source` with the shared SFC splitter, lower its template
    /// through L1→L2, and flatten the page. No template → no nodes.
    ///
    /// # Errors
    ///
    /// [`HostError::Split`] when the SFC container cannot be split.
    pub fn build(source: &str, filename: &str) -> Result<Self, HostError> {
        Self::build_selected(source, filename, Projections::default())
    }

    pub(super) fn build_selected(
        source: &str,
        filename: &str,
        projections: Projections,
    ) -> Result<Self, HostError> {
        let descriptor = parse_sfc(source, SfcParseOptions::default())
            .map_err(|error| HostError::Split(error.message.to_string()))?;
        let mut document = Self {
            filename: filename.to_owned(),
            source: source.to_owned(),
            production: super::production::ProductionDocument::default(),
            nodes: Vec::new(),
            scopes: Vec::new(),
            texts: SideTable::new(),
        };
        if let Some(template) = descriptor.template.as_ref() {
            // Script and custom-block projections do not read the template, so
            // an unsupported template only drops the template records for them.
            match document.lower_template(source, template) {
                Err(_) if projections.any() => {}
                result => result?,
            }
        }
        projections.append(&mut document, &descriptor);
        Ok(document)
    }

    fn lower_template(
        &mut self,
        source: &str,
        template: &vize_croquis::sfc::SfcTemplateBlock<'_>,
    ) -> Result<(), HostError> {
        if !vize_l1::container::lang::is_html_template(template.lang.as_deref())
            || template.src.is_some()
        {
            return Err(HostError::Split(
                "JS plugin visits require an inline HTML template; preprocess template dialects through their compiler integration"
                    .into(),
            ));
        }
        let (start, end) = (template.loc.start, template.loc.end);
        let Some(content) = source.get(start..end) else {
            return Ok(());
        };
        let root = SourceRoot::new(source).map_err(|_| HostError::Split("too large".into()))?;
        let block = root
            .block(content, start as u32)
            .map_err(|_| HostError::Split("template is not a source slice".into()))?;
        let allocator = Allocator::new();
        let (tree, errors) = vize_l1::markup::parse(&allocator, content);
        let mut lowered = lower_source_block(&allocator, &tree, &errors, block);
        // L2 already counted the template ops. Grow only for extra projections.
        let mut walk = Walk {
            nodes: Vec::with_capacity(lowered.op_count as usize),
        };
        walk.region(&lowered.artifact.root, None);
        self.nodes = walk.nodes;
        self.texts = core::mem::take(&mut lowered.artifact.texts);
        // Visit only populated scopes, then restore page order in the output buffer.
        for (node, facts) in lowered.artifact.scopes.iter() {
            let names = facts.bindings.iter().map(|b| b.name.to_string()).collect();
            self.scopes.push((node.index(), names));
        }
        self.scopes.sort_unstable_by_key(|(id, _)| *id);
        Ok(())
    }

    /// 1-based line and UTF-16 column of a byte offset.
    #[must_use]
    pub fn position(&self, offset: u32) -> (u32, u32) {
        let offset = (offset as usize).min(self.source.len());
        let offset = self.source.floor_char_boundary(offset);
        let before = self.source.get(..offset).unwrap_or_default();
        let current_line = before.rsplit_once('\n').map_or(before, |(_, line)| line);
        let line = before.bytes().filter(|byte| *byte == b'\n').count() + 1;
        let column = current_line.encode_utf16().count() + 1;
        (line as u32, column as u32)
    }
}

#[derive(Default)]
struct Walk {
    nodes: Vec<PluginNode>,
}

impl Walk {
    /// Append a node filled in by `fill`; returns its index.
    fn push(
        &mut self,
        parent: Option<u32>,
        kind: &'static str,
        span: Span,
        fill: impl FnOnce(&mut PluginNode),
    ) -> usize {
        let at = self.nodes.len();
        let node = self.nodes.push_mut(PluginNode {
            id: at as u32,
            parent,
            kind,
            start: span.start,
            end: span.end,
            name: None,
            value: None,
            first_string_argument: None,
            attrs: Vec::new(),
            attribute_spans: Vec::new(),
            alias: None,
            modifiers: Vec::new(),
            expression_span: None,
            value_span: None,
        });
        fill(node);
        at
    }

    fn region(&mut self, region: &Region<'_>, parent: Option<u32>) {
        for op in region.ops.iter() {
            self.op(op, parent);
        }
    }

    fn op(&mut self, op: &Op<'_>, parent: Option<u32>) {
        match op {
            Op::Element(element) => {
                let at = self.push(parent, op.mnemonic(), element.span, |node| {
                    node.name = Some(element.tag.to_owned());
                    node.attrs = attrs(&element.attributes);
                    node.attribute_spans =
                        element.attributes.iter().map(|attr| attr.span).collect();
                });
                self.bindings(&element.bindings, at as u32);
                self.region(&element.children, Some(at as u32));
            }
            Op::Component(component) => {
                let at = self.push(parent, op.mnemonic(), component.span, |node| {
                    node.name = Some(component.name.to_owned());
                    node.attrs = attrs(&component.attributes);
                    node.attribute_spans =
                        component.attributes.iter().map(|attr| attr.span).collect();
                });
                self.bindings(&component.bindings, at as u32);
                self.region(&component.children, Some(at as u32));
            }
            Op::Text(text) => {
                self.push(parent, op.mnemonic(), text.span, |node| {
                    node.value = Some(text.content.to_owned());
                    node.value_span = Some(text.span);
                });
            }
            Op::Interpolation(interpolation) | Op::ChildValue(interpolation) => {
                self.push(parent, op.mnemonic(), interpolation.span, |node| {
                    let expression = &interpolation.expression;
                    node.value = Some(expression.source().to_owned());
                    let compound = matches!(
                        expression,
                        ExprRef::Opaque(opaque) if opaque.reason == OpaqueReason::Compound
                    );
                    node.expression_span = (!compound).then(|| expression.span());
                    node.value_span = node.expression_span;
                });
            }
            Op::Comment(comment) => {
                self.push(parent, op.mnemonic(), comment.span, |node| {
                    node.value = Some(comment.content.to_owned());
                });
            }
            Op::If(if_op) => {
                let at = self.push(parent, op.mnemonic(), if_op.span, |_| {}) as u32;
                for branch in if_op.branches.iter() {
                    self.region(&branch.region, Some(at));
                }
            }
            Op::And(and) => {
                let at = self.push(parent, op.mnemonic(), and.span, |node| {
                    node.value = Some(and.left.source().to_owned());
                }) as u32;
                self.region(&and.region, Some(at));
            }
            Op::For(for_op) => {
                let binding = &for_op.binding;
                let at = self.push(parent, op.mnemonic(), for_op.span, |node| {
                    node.value = Some(binding.source.source().to_owned());
                    node.value_span = Some(binding.source.span());
                    node.alias = Some(ForAlias {
                        value: binding.value.source().to_owned(),
                        key: binding.key.as_ref().map(expr_text),
                        index: binding.index.as_ref().map(expr_text),
                    });
                });
                self.region(&for_op.region, Some(at as u32));
                if let Some(empty) = for_op.empty_region() {
                    // Empty content has no per-item aliases.
                    self.region(empty, parent);
                }
            }
            Op::OriginalFor(for_op) => {
                // This region-only view cannot export the File-owned head.
                let at = self.push(parent, op.mnemonic(), for_op.span, |_| {});
                self.region(&for_op.region, Some(at as u32));
            }
            Op::Slot(slot) => {
                let at = self.push(parent, op.mnemonic(), slot.span, |node| {
                    node.name = static_name(Some(&slot.name));
                    node.attrs = attrs(&slot.attributes);
                    node.attribute_spans = slot.attributes.iter().map(|attr| attr.span).collect();
                });
                self.bindings(&slot.bindings, at as u32);
                self.region(&slot.fallback, Some(at as u32));
            }
        }
    }

    fn bindings(&mut self, bindings: &[BindingOp<'_>], owner: u32) {
        for binding in bindings {
            let (span, name, value) = binding_parts(binding);
            self.push(Some(owner), binding.mnemonic(), span, |node| {
                node.name = name;
                node.value = value;
                node.value_span = binding_value_span(binding);
                if let BindingOp::VueDirective(directive) = binding {
                    node.modifiers = directive
                        .modifiers
                        .iter()
                        .map(|modifier| (*modifier).to_owned())
                        .collect();
                }
            });
        }
    }
}

fn expr_text(expr: &ExprRef<'_>) -> String {
    expr.source().to_owned()
}

fn static_name(name: Option<&DynamicName<'_>>) -> Option<String> {
    match name {
        Some(DynamicName::Static(name)) => Some((*name).to_owned()),
        _ => None,
    }
}

fn attrs(attributes: &[vize_l2::op::Attribute<'_>]) -> Vec<(String, Option<String>)> {
    let own =
        |attr: &vize_l2::op::Attribute<'_>| (attr.name.to_owned(), attr.value.map(str::to_owned));
    attributes.iter().map(own).collect()
}

/// Where a binding's `value` expression was authored.
fn binding_value_span(binding: &BindingOp<'_>) -> Option<Span> {
    let expression = match binding {
        BindingOp::Bind(bind) => bind.value.as_ref(),
        BindingOp::On(on) => return on.expression().map(|expression| expression.span()),
        BindingOp::Model(model) => Some(&model.contract.read),
        BindingOp::SlotContent(slot) => slot.params.as_ref(),
        BindingOp::VueDirective(directive) => directive.value.as_ref(),
        BindingOp::SlotsObject(object) => Some(&object.value),
        _ => None,
    };
    expression.map(ExprRef::span)
}

/// A binding line's span, static name and expression text.
fn binding_parts(binding: &BindingOp<'_>) -> (Span, Option<String>, Option<String>) {
    let value = |expr: Option<&ExprRef<'_>>| expr.map(expr_text);
    match binding {
        BindingOp::Bind(bind) => (
            bind.span,
            static_name(bind.name.as_ref()),
            value(bind.value.as_ref()),
        ),
        BindingOp::On(on) => (
            on.span,
            static_name(on.name.as_ref()),
            value(on.expression().as_ref()),
        ),
        BindingOp::Model(model) => (
            model.span,
            static_name(model.argument.as_ref()),
            Some(expr_text(&model.contract.read)),
        ),
        BindingOp::SlotContent(slot) => (
            slot.span,
            static_name(slot.name.as_ref()),
            value(slot.params.as_ref()),
        ),
        BindingOp::VueDirective(directive) => (
            directive.span,
            Some(directive.name.to_owned()),
            value(directive.value.as_ref()),
        ),
        BindingOp::SlotsObject(object) => (
            object.span,
            Some("slots".to_owned()),
            value(Some(&object.value)),
        ),
        BindingOp::VueCssBind(op) => (op.span, None, None),
        BindingOp::VueSync(op) => (op.span, None, None),
        BindingOp::VueSlotScope(op) => (op.span, None, None),
        BindingOp::VueOnce(op) => (op.span, None, None),
        BindingOp::VueMemo(op) => (op.span, None, None),
        BindingOp::VueShow(op) => (op.span, None, None),
        BindingOp::VueHtml(op) => (op.span, None, None),
        BindingOp::VueText(op) => (op.span, None, None),
        BindingOp::VueCloak(op) => (op.span, None, None),
    }
}

#[cfg(test)]
mod host_empty_tests;

#[cfg(test)]
mod tests {
    use super::binding_parts;
    use vize_l0::{Allocator, Box, Span, Vec};
    use vize_l2::expr::ExprRef;
    use vize_l2::op::{BindingOp, SlotsObjectOp, VueDirectiveOp};

    #[test]
    fn typed_slots_preserve_the_complete_plugin_name_value_and_span_tuple() {
        let allocator = Allocator::new();
        let span = Span::new(0, 25);
        let value = ExprRef::parse_js_in(&allocator, "getSlots(owner)", Span::new(9, 24));
        let typed = BindingOp::SlotsObject(Box::new_in(
            SlotsObjectOp { value, span },
            &allocator.as_oxc(),
        ));
        let legacy = BindingOp::VueDirective(Box::new_in(
            VueDirectiveOp {
                name: "slots",
                argument: None,
                modifiers: Vec::new_in(&allocator.as_oxc()),
                value: Some(value),
                span,
            },
            &allocator.as_oxc(),
        ));
        assert_eq!(
            binding_parts(&typed),
            (
                span,
                Some("slots".to_owned()),
                Some("getSlots(owner)".to_owned())
            )
        );
        assert_eq!(binding_parts(&typed), binding_parts(&legacy));
        // The typed internal operation has its own explicit AST kind. This is
        // not a claim that the entire plugin document protocol is unchanged.
        assert_eq!(typed.mnemonic(), "ui.slots-object");
    }
}

#[cfg(feature = "plugin-template-facts")]
mod observed;

mod parts;
pub use parts::InterpolationPart;

#[cfg(test)]
mod interpolation_tests;
#[cfg(test)]
mod model_expression_tests;
