//! Syntax checks for the code of branches pug skips: its lexer rejects
//! an invalid expression wherever it appears.

use vize_ir_l1::markup::pug::{
    PugAttrItem, PugBlock, PugHtmlItem, PugInline, PugNode, PugRefusal, PugTag, PugTagPart,
    PugText, PugTextPiece,
};
use vize_shared_lib::{String, cstr};

use super::control::interpolated;
use super::emit::Emitter;
use super::eval;
use super::heads::{Branch, Each, branch, each};

impl Emitter<'_> {
    /// pug's lexer rejects an invalid expression wherever it appears.
    pub(super) fn check_expression(&mut self, source: &str) {
        if !eval::parses(source) {
            let span = self.text_span(source);
            let message = cstr!("pug code `{}` is not valid JavaScript", source.trim());
            self.error(span, message);
        }
    }

    /// Syntax-check the expressions of nodes pug does not run.
    pub(super) fn check(&mut self, nodes: &[PugNode<'_>]) {
        for node in nodes {
            vize_shared_lib::ensure_sufficient_stack(|| self.check_node(node));
        }
    }

    fn check_node(&mut self, node: &PugNode<'_>) {
        match node {
            PugNode::Tag(tag) => self.check_tag(tag),
            PugNode::Call(call) => {
                // pug's lexer checks `[args]` and an interpolated name.
                if let Some(args) = call.arguments()
                    && !eval::parses(&cstr!("[{args}]"))
                {
                    let span = self.text_span(args);
                    let message = cstr!("pug mixin arguments `{}` are not valid JavaScript", args);
                    self.error(span, message);
                }
                let name = call.head.text.get(1..).unwrap_or_default();
                let name = name.trim_start_matches(super::literal::is_js_space);
                if name.starts_with("#{")
                    && let Some(source) = interpolated(name)
                {
                    self.check_expression(source);
                }
                self.check_tag(&call.tag);
            }
            PugNode::Text(text) => self.check_text(text),
            PugNode::TextBlock(block) => self.check_text(&block.text),
            PugNode::Code(code) if code.buffered() => self.check_expression(code.code.text),
            PugNode::Html(html) => {
                for item in &html.items {
                    match item {
                        PugHtmlItem::Line(text) => self.check_text(text),
                        PugHtmlItem::Block(nodes) => self.check(nodes),
                        PugHtmlItem::Code(code) if code.buffered() => {
                            self.check_expression(code.code.text);
                        }
                        PugHtmlItem::Code(_) => {}
                    }
                }
            }
            PugNode::Refused(refused) => {
                match refused.refusal {
                    PugRefusal::Conditional => {
                        if let Ok(Branch::If { test, .. } | Branch::ElseIf(test)) =
                            branch(refused.head.text)
                        {
                            self.check_expression(test);
                        }
                    }
                    PugRefusal::Each => match each(refused.head.text) {
                        Ok(Each::In { subject, .. } | Each::Of { subject, .. }) => {
                            self.check_expression(subject);
                        }
                        Err(message) => {
                            let span = self.span(&refused.head);
                            self.error(span, String::from(message));
                        }
                    },
                    _ => {}
                }
                self.check(&refused.block);
            }
            _ => {}
        }
    }

    fn check_tag(&mut self, tag: &PugTag<'_>) {
        for part in &tag.parts {
            let PugTagPart::Attrs(group) = part else {
                continue;
            };
            for item in &group.items {
                if let PugAttrItem::Attr(attr) = item
                    && let Some(value) = &attr.value
                {
                    self.check_expression(value.text);
                }
            }
        }
        match &tag.inline {
            PugInline::Text(text) => self.check_text(text),
            PugInline::Code(code) if code.buffered() => {
                self.check_expression(code.code.text);
            }
            PugInline::Expansion { node, .. } => self.check_node(node),
            _ => {}
        }
        match &tag.block {
            PugBlock::Nodes(nodes) => self.check(nodes),
            PugBlock::Text(text) => self.check_text(text),
        }
    }

    fn check_text(&mut self, text: &PugText<'_>) {
        for piece in &text.pieces {
            match piece {
                PugTextPiece::Code(token) => {
                    if let Some(source) = interpolated(token.text) {
                        self.check_expression(source);
                    }
                }
                PugTextPiece::Interpolation(interpolation) => self.check(&interpolation.nodes),
                _ => {}
            }
        }
    }
}
