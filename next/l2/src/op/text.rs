//! `ui.text` / `ui.interpolation` / `ui.comment` payloads.

use vize_shared_lib::Span;

use crate::expr::ExprRef;

/// `ui.text` - static text content.
#[derive(Debug)]
pub struct TextOp<'a> {
    /// The text exactly as it should render, a slice of the source (or of
    /// a lowering's arena where entity decoding rewrote it).
    pub content: &'a str,
    /// The text's source range.
    pub span: Span,
}

/// `ui.interpolation` / `ui.jsx-child` expression payload.
/// The enclosing op discriminant owns the rendering contract.
#[derive(Debug)]
pub struct InterpolationOp<'a> {
    /// The rendered expression.
    pub expression: ExprRef<'a>,
    /// Whether the expression is Vue 0.x/1.x triple-mustache raw HTML.
    ///
    /// Raw HTML bypasses display-string escaping but retains the parsed
    /// expression and its authored coordinates for prefixing and diagnostics.
    pub raw_html: bool,
    /// The interpolation's full source range, delimiters included.
    pub span: Span,
}

/// `ui.comment` - an authored template comment kept for DOM output.
#[derive(Debug)]
pub struct CommentOp<'a> {
    /// The comment body, without the `<!--` / `-->` delimiters.
    pub content: &'a str,
    /// The comment's full source range.
    pub span: Span,
}

/// See [`crate::op`] for the guard rationale.
#[cfg(target_pointer_width = "64")]
const _: () = {
    assert!(core::mem::size_of::<TextOp<'_>>() == 24);
    assert!(core::mem::size_of::<InterpolationOp<'_>>() == 32);
    assert!(core::mem::size_of::<CommentOp<'_>>() == 24);
};
