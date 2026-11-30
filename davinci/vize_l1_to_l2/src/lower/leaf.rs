//! Leaf children: text, interpolations, comments, and the L1 node kinds L2 does
//! not carry (processing instructions, `Unexpected` holes).
//!
//! Dropping is never silent: every non-lowered node leaves a provenance
//! record (the survival law), and the bytes stay recoverable through L1.
//! No *new* diagnostic accompanies a drop — the tokenizer's
//! `SurfaceError`s already cover the malformed spellings (stray end
//! tags, bogus declarations), and L1→L2 must not report the same bytes
//! twice. The one exception is an end tag that closes nothing on the DOM and
//! Vapor compile lanes, whose parse runs without those structural errors.

use vize_l0::diag::Diagnostic;
use vize_l0::{Box, Span, String, Vec, cstr};
use vize_l1::markup::{Interpolation, SurfaceChild, Token};

use vize_l2::op::{CommentOp, InterpolationOp, Op, TextOp};
use vize_l2::provenance::ProvenanceSink;

use super::cx::Cx;
use super::expr::{desc, interpolation_expr_at};

/// Lower one non-element child.
pub(crate) fn lower_leaf<'a>(
    cx: &mut Cx<'a, impl ProvenanceSink>,
    child: &SurfaceChild<'a>,
    out: &mut Vec<'a, Op<'a>>,
) {
    match child {
        // Elements take the structural path; a slip here is a lowering
        // bug, and totality still holds (the child is skipped, never a
        // panic outside debug builds).
        SurfaceChild::Element(_) => debug_assert!(false, "elements take the structural path"),
        SurfaceChild::Text(token) => lower_text(cx, token, token.text, out),
        SurfaceChild::Interpolation(node) => lower_interpolation(cx, node, out),
        SurfaceChild::Comment(token) => {
            // `@vize:` comments stay in the tree: the SSR walker renders them
            // even when ordinary comments are off.
            if cx.preserve_comments() || keeps_directive_comment(token.text) {
                lower_comment(cx, token, out);
            } else {
                let span = cx.token_span(token);
                cx.record("drop.comment", None, token.text, String::default, span);
            }
        }
        SurfaceChild::Cdata(token) => lower_cdata(cx, token, out),
        SurfaceChild::ProcessingInstruction(token) => {
            let span = cx.token_span(token);
            cx.record(
                "drop.processing-instruction",
                None,
                token.text,
                String::default,
                span,
            );
        }
        SurfaceChild::Unexpected(token) => {
            let span = cx.token_span(token);
            cx.record("drop.unexpected", None, token.text, String::default, span);
            // The DOM and Vapor compile lanes, the ones that keep `v-pre` tags literal.
            if cx.literal_v_pre_tags() && token.text.starts_with("</") {
                report_unmatched_end_tag(&mut cx.diagnostics, span);
            }
        }
    }
}

/// The compile lanes emit without the shipped parser, so they refuse a page
/// with an end tag that closes nothing; that parser then decides its error.
/// One instance for every provenance sink, so the lowering compiles as before.
#[cold]
#[inline(never)]
fn report_unmatched_end_tag(diagnostics: &mut alloc::vec::Vec<Diagnostic>, span: Span) {
    diagnostics.push(crate::exemptions::surface_syntax(
        span,
        vize_l0::ErrorCode::InvalidEndTag.message(),
    ));
}

/// `ui.text`. `content` is the rendered text — the authored bytes, or
/// the condensed rewrite the P2-9 text plan decided (`lower::text`);
/// entity decoding stays out of scope (the L1 v1 no-decoding deviation,
/// re-recorded in the installment-4 record).
pub(crate) fn lower_text<'a>(
    cx: &mut Cx<'a, impl ProvenanceSink>,
    token: &Token<'a>,
    content: &'a str,
    out: &mut Vec<'a, Op<'a>>,
) {
    let node = cx.mint_op();
    let span = cx.token_span(token);
    cx.record(
        "lower.text",
        node,
        token.text,
        || String::from("ui.text"),
        span,
    );
    out.push(Op::Text(Box::new_in(
        TextOp { content, span },
        &cx.allocator,
    )));
}

/// `ui.interpolation`: the delimited content, trimmed, through the total
/// admission rule.
fn lower_interpolation<'a>(
    cx: &mut Cx<'a, impl ProvenanceSink>,
    node: &Interpolation<'a>,
    out: &mut Vec<'a, Op<'a>>,
) {
    let id = cx.mint_op();
    let span = Span::new(cx.offset(node.open.text), cx.token_span(&node.close).end);
    let expression = interpolation_expr_at(cx, node.content.text);
    cx.record(
        "lower.interpolation",
        id,
        node.content.text,
        || cstr!("ui.interpolation {}", desc(&expression)),
        span,
    );
    out.push(Op::Interpolation(Box::new_in(
        InterpolationOp {
            expression,
            raw_html: node.is_raw_html(),
            span,
        },
        &cx.allocator,
    )));
}

fn lower_comment<'a>(
    cx: &mut Cx<'a, impl ProvenanceSink>,
    token: &Token<'a>,
    out: &mut Vec<'a, Op<'a>>,
) {
    let node = cx.mint_op();
    let span = cx.token_span(token);
    cx.record(
        "lower.comment",
        node,
        token.text,
        || String::from("ui.comment"),
        span,
    );
    out.push(Op::Comment(Box::new_in(
        CommentOp {
            content: comment_content(token.text),
            span,
        },
        &cx.allocator,
    )));
}

/// `@vize:` directive comments are rendered by the legacy SSR walker.
pub(crate) fn keeps_directive_comment(text: &str) -> bool {
    let inner = text.strip_prefix("<!--").unwrap_or(text);
    let inner = inner.strip_suffix("-->").unwrap_or(inner);
    vize_l0::directive::parse_vize_directive(inner, 1, 0).is_some()
}

fn comment_content(text: &str) -> &str {
    text.strip_prefix("<!--")
        .and_then(|inner| inner.strip_suffix("-->"))
        .unwrap_or(text)
}

/// A CDATA section's content is text (the foreign-namespace reading);
/// the framing is dropped with the record naming the rule.
fn lower_cdata<'a>(
    cx: &mut Cx<'a, impl ProvenanceSink>,
    token: &Token<'a>,
    out: &mut Vec<'a, Op<'a>>,
) {
    let inner = token.text.strip_prefix("<![CDATA[").unwrap_or(token.text);
    let inner = inner.strip_suffix("]]>").unwrap_or(inner);
    let node = cx.mint_op();
    let span = cx.span_of(inner);
    cx.record(
        "lower.cdata-text",
        node,
        token.text,
        || String::from("ui.text"),
        span,
    );
    out.push(Op::Text(Box::new_in(
        TextOp {
            content: inner,
            span,
        },
        &cx.allocator,
    )));
}
