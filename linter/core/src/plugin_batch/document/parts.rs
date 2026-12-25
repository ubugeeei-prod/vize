//! The parts of a `ui.interpolation` record: its `parts` field and the
//! report target that names one part.
//!
//! A single mustache is one dynamic part. A merged run of text and mustaches
//! keeps the parts the lowering recorded beside its compound op, so a rule can
//! read and report each expression or static text on its own authored range
//! while the record itself stays byte-identical for existing consumers.

#![expect(
    clippy::disallowed_types,
    reason = "N-API values cross the boundary as std `String`s"
)]

use serde::Serialize;
use vize_shared_lib::Span;
use vize_shared_lib::id::NodeId;

use super::{PluginDocument, PluginNode};

/// One part of a `ui.interpolation` record, in document order.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct InterpolationPart {
    /// The trimmed expression of a dynamic part, or the rendered text of a
    /// static one (whitespace condensed as Vue renders it).
    pub value: String,
    /// Whether the part renders an expression.
    pub dynamic: bool,
    /// Authored UTF-8 start: the expression inside its delimiters, or the
    /// static text as authored.
    pub start: u32,
    /// Authored UTF-8 exclusive end.
    pub end: u32,
}

impl PluginDocument {
    /// The parts of a `ui.interpolation` record; `None` for any other kind.
    #[must_use]
    pub fn interpolation_parts(&self, node: &PluginNode) -> Option<Vec<InterpolationPart>> {
        if node.kind != "ui.interpolation" {
            return None;
        }
        if let Some(compound) = self.compound(node) {
            let part = |part: &vize_ir_l2::analysis::text_facts::TextPart| {
                let span = self.part_range(part);
                let value = if part.dynamic || !part.text.contains('&') {
                    part.text.as_str().to_owned()
                } else {
                    vize_compiler_emitter::targets::dom::artifact::decode_html_entities(
                        part.text.as_str(),
                    )
                    .as_str()
                    .to_owned()
                };
                InterpolationPart {
                    value,
                    dynamic: part.dynamic,
                    start: span.start,
                    end: span.end,
                }
            };
            return Some(compound.parts.iter().map(part).collect());
        }
        let span = node.expression_span?;
        Some(vec![InterpolationPart {
            value: node.value.clone()?,
            dynamic: true,
            start: span.start,
            end: span.end,
        }])
    }

    /// The authored range of part `index` of a `ui.interpolation` record.
    #[must_use]
    pub fn part_span(&self, node: &PluginNode, index: usize) -> Option<Span> {
        if node.kind != "ui.interpolation" {
            return None;
        }
        match self.compound(node) {
            Some(compound) => compound.parts.get(index).map(|part| self.part_range(part)),
            None => node.expression_span.filter(|_| index == 0),
        }
    }

    fn compound(&self, node: &PluginNode) -> Option<&vize_ir_l2::analysis::text_facts::TextParts> {
        self.texts.get(NodeId::from_index(node.id)?)
    }

    /// A static part's authored token, or a dynamic part's trimmed expression
    /// between its `{{ }}` (or raw-HTML `{{{ }}}`) delimiters.
    ///
    /// A dynamic part's recorded end may extend over a dropped comment that
    /// follows it, so the expression ends at the first closing delimiter, as
    /// Vue's tokenizer ends it. The authored text is measured, never the
    /// recorded expression, which may be entity-decoded.
    fn part_range(&self, part: &vize_ir_l2::analysis::text_facts::TextPart) -> Span {
        if !part.dynamic {
            return part.span;
        }
        let (width, close) = if part.raw_html { (3, "}}}") } else { (2, "}}") };
        let start = part.span.start.saturating_add(width).min(part.span.end);
        let rest = self
            .source
            .get(start as usize..part.span.end as usize)
            .unwrap_or_default();
        let inner = rest
            .find(close)
            .map_or(rest, |end| rest.get(..end).unwrap_or(rest));
        let lead = (inner.len() - inner.trim_start().len()) as u32;
        let from = start + lead;
        Span::new(from, from + inner.trim().len() as u32)
    }
}
