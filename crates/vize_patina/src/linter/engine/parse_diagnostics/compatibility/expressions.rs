//! Template expressions that a JavaScript parser rejects but Vue compiles.
//!
//! * An empty interpolation renders as an empty string.
//! * A simple identifier is rewritten to a context property before Vue
//!   parses it as JavaScript, so a reserved word such as `class` in
//!   `:class="class"` compiles to `$props.class` / `_ctx.class`. Vue takes
//!   that path for a directive value or dynamic argument exactly as written,
//!   and for an interpolation or `v-for` source after trimming it.

use vize_l0::Span;
use vize_l1::markup::{SurfaceChild, SurfaceTree, Token};

/// Where a rejected expression was written.
enum Owner {
    /// The authored interpolation content.
    Interpolation((usize, usize)),
    /// A `v-for` value: Vue trims the iterated source before reading it.
    ForValue,
    /// Any other directive value; `whole` when the span is the full value.
    Value { whole: bool },
    /// A dynamic argument inside an attribute name.
    Name,
}

pub(super) fn is_accepted_by_vue(tree: &SurfaceTree<'_>, span: Span) -> bool {
    let Some(text) = tree.source.get(span.start as usize..span.end as usize) else {
        return false;
    };
    if text.trim().is_empty() {
        return in_empty_interpolation(tree.source, &tree.children, span);
    }
    accepts_identifier(tree, span, text)
}

/// Whether Vue reads the rejected non-empty `text` at `span` as a simple
/// identifier. Kept out of line: valid templates never reach it.
#[cold]
#[inline(never)]
fn accepts_identifier(tree: &SurfaceTree<'_>, span: Span, text: &str) -> bool {
    // Every accepted form is identifier-shaped once trimmed, so other
    // rejected expressions skip locating their owner.
    if !is_simple_identifier(text.trim_matches(is_vue_whitespace)) {
        return false;
    }
    match owner(tree.source, &tree.children, span) {
        // Lowering trims with Rust's broader whitespace set, so read the
        // authored content rather than the narrowed span.
        Some(Owner::Interpolation((start, end))) => tree
            .source
            .get(start..end)
            .is_some_and(|content| is_simple_identifier(content.trim_matches(is_vue_whitespace))),
        Some(Owner::ForValue) => {
            is_simple_identifier(text) && only_padded_by(tree.source, span, is_js_trim_whitespace)
        }
        Some(Owner::Name) => {
            is_simple_identifier(text) && only_padded_by(tree.source, span, |_| false)
        }
        Some(Owner::Value { whole: true }) => is_simple_identifier(text),
        Some(Owner::Value { whole: false }) | None => false,
    }
}

/// Vue's `isSimpleIdentifier`: `!/^$|^\d|[^\$\w\xA0-\uFFFF]/.test(name)`.
fn is_simple_identifier(text: &str) -> bool {
    let mut chars = text.chars();
    chars
        .next()
        .is_some_and(|first| !first.is_ascii_digit() && is_identifier_char(first))
        && chars.all(is_identifier_char)
}

fn is_identifier_char(character: char) -> bool {
    character == '$'
        || character == '_'
        || character.is_ascii_alphanumeric()
        || character >= '\u{A0}'
}

/// The whitespace Vue's tokenizer trims around interpolation text.
fn is_vue_whitespace(character: char) -> bool {
    matches!(character, ' ' | '\t' | '\n' | '\r' | '\u{C}')
}

/// Whitespace JavaScript's `String.prototype.trim` removes; unlike Rust's
/// `char::is_whitespace` it keeps U+0085.
fn is_js_trim_whitespace(character: char) -> bool {
    character.is_whitespace() && character != '\u{85}'
}

/// Whether every whitespace character lowering trimmed next to `span` is one
/// `allowed` also trims.
fn only_padded_by(source: &str, span: Span, allowed: fn(char) -> bool) -> bool {
    let before = source.get(..span.start as usize).unwrap_or_default();
    let after = source.get(span.end as usize..).unwrap_or_default();
    before
        .chars()
        .rev()
        .take_while(|character| character.is_whitespace())
        .chain(
            after
                .chars()
                .take_while(|character| character.is_whitespace()),
        )
        .all(allowed)
}

/// The authored byte range of a token borrowed from `source`.
fn token_range(source: &str, token: &Token<'_>) -> (usize, usize) {
    let start = (token.text.as_ptr() as usize)
        .checked_sub(source.as_ptr() as usize)
        .unwrap_or(usize::MAX);
    (start, start.saturating_add(token.text.len()))
}

fn contains((start, end): (usize, usize), span: Span) -> bool {
    start <= span.start as usize && span.end as usize <= end
}

/// Whether `span` sits in an interpolation whose authored content is blank to
/// Vue's `content.trim()`, which keeps U+0085 that Rust's `trim` removes.
fn in_empty_interpolation(source: &str, children: &[SurfaceChild<'_>], span: Span) -> bool {
    children.iter().any(|child| match child {
        SurfaceChild::Interpolation(interpolation) => {
            let (start, end) = token_range(source, &interpolation.content);
            contains((start, end), span)
                && source
                    .get(start..end)
                    .is_some_and(|content| content.trim_matches(is_js_trim_whitespace).is_empty())
        }
        SurfaceChild::Element(element) => vize_l0::recursion::ensure_sufficient_stack(|| {
            in_empty_interpolation(source, &element.children, span)
        }),
        _ => false,
    })
}

fn owner(source: &str, children: &[SurfaceChild<'_>], span: Span) -> Option<Owner> {
    children.iter().find_map(|child| match child {
        SurfaceChild::Interpolation(interpolation) => {
            let content = token_range(source, &interpolation.content);
            contains(content, span).then_some(Owner::Interpolation(content))
        }
        SurfaceChild::Element(element) => {
            element
                .open
                .attrs
                .iter()
                .find_map(|attr| {
                    if contains(token_range(source, &attr.name), span) {
                        return Some(Owner::Name);
                    }
                    let value = token_range(source, &attr.value.as_ref()?.content);
                    if !contains(value, span) {
                        return None;
                    }
                    // `v-for` has no shorthand.
                    Some(if attr.name.text == "v-for" {
                        Owner::ForValue
                    } else {
                        Owner::Value {
                            whole: value == (span.start as usize, span.end as usize),
                        }
                    })
                })
                .or_else(|| {
                    vize_l0::recursion::ensure_sufficient_stack(|| {
                        owner(source, &element.children, span)
                    })
                })
        }
        _ => None,
    })
}
