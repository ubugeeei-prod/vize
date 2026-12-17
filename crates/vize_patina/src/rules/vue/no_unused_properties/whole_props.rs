//! Whether a template reads the props object as a whole, which uses every
//! prop.

use super::usage::{is_identifier_char, is_identifier_start};

/// The props object's name. The token scan records it for `$props.msg` and
/// for a whole-object read alike.
pub(super) const PROPS_OBJECT: &str = "$props";

/// Whether `template` reads the props object as a whole (`v-bind="$props"`,
/// `$props[key]`), which uses every prop. `$props.msg` reads only `msg`.
///
/// Only consulted when the token scan has recorded [`PROPS_OBJECT`], so a
/// template without it pays nothing. Counting a `$props` in a comment or a
/// text node only suppresses findings, the safe direction for this rule.
pub(super) fn reads_whole_props(template: &str) -> bool {
    template.match_indices(PROPS_OBJECT).any(|(start, _)| {
        let end = start + PROPS_OBJECT.len();
        let standalone = !template
            .get(..start)
            .and_then(|before| before.chars().next_back())
            .is_some_and(is_identifier_char)
            && !template
                .get(end..)
                .and_then(|after| after.chars().next())
                .is_some_and(is_identifier_char);
        standalone
            && is_props_object(template.get(..start).unwrap_or_default())
            && !reads_member(template, end)
    })
}

/// Whether a `$props` token preceded by `before` is Vue's props object: bare
/// `$props` or `this.$props`, not a member of another object (`state.$props`).
fn is_props_object(before: &str) -> bool {
    let before = before.trim_end();
    // `...$props` spreads the props object; its last dot is not a member access.
    if before.ends_with("...") {
        return true;
    }
    let Some(object) = before
        .strip_suffix("?.")
        .or_else(|| before.strip_suffix('.'))
    else {
        return true;
    };
    let object = object.trim_end();
    object
        .strip_suffix("this")
        .is_some_and(|rest| !rest.chars().next_back().is_some_and(is_identifier_char))
}

/// Whether the text after a token at `end` reads a named member (`.name` or
/// `?.name`).
fn reads_member(source: &str, end: usize) -> bool {
    let rest = skip_trivia(source.get(end..).unwrap_or_default());
    rest.strip_prefix("?.")
        .or_else(|| rest.strip_prefix('.'))
        .and_then(|member| skip_trivia(member).chars().next())
        .is_some_and(is_identifier_start)
}

/// `source` without leading whitespace and JavaScript comments.
fn skip_trivia(mut source: &str) -> &str {
    loop {
        source = source.trim_start();
        if let Some(rest) = source.strip_prefix("/*") {
            source = rest
                .find("*/")
                .map_or("", |close| rest.get(close + 2..).unwrap_or_default());
        } else if let Some(rest) = source.strip_prefix("//") {
            source = rest
                .find('\n')
                .map_or("", |newline| rest.get(newline..).unwrap_or_default());
        } else {
            return source;
        }
    }
}
