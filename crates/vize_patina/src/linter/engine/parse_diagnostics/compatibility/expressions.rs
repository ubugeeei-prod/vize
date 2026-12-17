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
    Interpolation,
    /// A `v-for` value: Vue trims the iterated source before reading it.
    ForValue,
    /// Any other directive value; `whole` when the span is the full value.
    Value {
        whole: bool,
    },
    /// A dynamic argument inside an attribute name.
    Name,
}

pub(super) fn is_accepted_by_vue(tree: &SurfaceTree<'_>, span: Span) -> bool {
    let Some(text) = tree.source.get(span.start as usize..span.end as usize) else {
        return false;
    };
    if text.trim().is_empty() {
        return in_interpolation(tree.source, &tree.children, span);
    }
    // Every other accepted form is identifier-shaped once trimmed, so other
    // rejected expressions skip locating their owner.
    if !is_simple_identifier(text.trim_matches(is_vue_whitespace)) {
        return false;
    }
    match owner(tree.source, &tree.children, span) {
        Some(Owner::Interpolation | Owner::ForValue) => true,
        Some(Owner::Value { whole: true } | Owner::Name) => is_simple_identifier(text),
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

fn in_interpolation(source: &str, children: &[SurfaceChild<'_>], span: Span) -> bool {
    children.iter().any(|child| match child {
        SurfaceChild::Interpolation(interpolation) => {
            contains(token_range(source, &interpolation.content), span)
        }
        SurfaceChild::Element(element) => vize_l0::recursion::ensure_sufficient_stack(|| {
            in_interpolation(source, &element.children, span)
        }),
        _ => false,
    })
}

fn owner(source: &str, children: &[SurfaceChild<'_>], span: Span) -> Option<Owner> {
    children.iter().find_map(|child| match child {
        SurfaceChild::Interpolation(interpolation) => {
            contains(token_range(source, &interpolation.content), span)
                .then_some(Owner::Interpolation)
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
