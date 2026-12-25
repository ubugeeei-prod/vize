//! Directive normalization and expression formatting.
//!
//! Handles Vue directive shorthand normalization (`v-bind:` -> `:`, `v-on:` -> `@`,
//! `v-slot:` -> `#`) and JS expression formatting in directive values.

use crate::{options::FormatOptions, script};
use vize_ir_l1::{
    embed::{
        Embed, EmbedSource, Grammar, Lang, Shape,
        syntax::{ForKeyword, parse_vue_for_head_once},
    },
    framework::vue::version::v3::DirectiveKind,
    markup::{ArgSyntax, DirectiveName, DirectiveSyntax, VueDirectives},
};
use vize_shared_lib::{Allocator, Span, String, ToCompactString, is_simple_identifier};

use super::literal_lines::{Representation, encode_reference_data};
use super::literal_spans::ValueLines;

mod entities;
mod normalize;
mod standalone;
use entities::decode_expression_attribute_entities;
pub(crate) use normalize::normalize_attribute_with_vue_version;

/// Determine if an attribute's value should be formatted as a JS expression.
pub(crate) fn should_format_expression(name: &str) -> bool {
    let head = directive_head(name);
    should_format_expression_with_head(name, head.as_ref())
}

pub(crate) fn should_format_expression_with_head(name: &str, head: Option<&DirectiveName>) -> bool {
    head.is_some_and(|head| {
        matches!(
            DirectiveKind::of(head, name),
            DirectiveKind::Bind
                | DirectiveKind::On
                | DirectiveKind::If
                | DirectiveKind::ElseIf
                | DirectiveKind::Show
                | DirectiveKind::For
                | DirectiveKind::Model
                | DirectiveKind::Html
                | DirectiveKind::Text
        )
    })
}

/// Use the same allocation-free directive grammar as the L1 Vue parser.
///
/// A grammar admission error is not guessed from string prefixes. The legacy
/// formatter keeps the authored attribute opaque instead of accidentally
/// treating a custom directive as a built-in expression surface.
pub(crate) fn directive_head(name: &str) -> Option<DirectiveName> {
    // `decompose` deliberately owns the grammar decision, but the grammar can
    // only admit Vue's five sigils. Keep ordinary HTML attributes off that
    // path: this helper is used by normalization, expression selection, and
    // sorting, so parsing every `class`/`id`/`data-*` attribute compounds in
    // formatter hot paths.
    if !matches!(name.as_bytes().first(), Some(b':' | b'.' | b'@' | b'#'))
        && !name.starts_with("v-")
    {
        return None;
    }
    VueDirectives.decompose(name, 0).ok().flatten()
}

pub(crate) fn static_directive_argument<'a>(
    name: &'a str,
    head: &DirectiveName,
) -> Option<&'a str> {
    match head.arg {
        Some(ArgSyntax::Static(span)) => span_text(name, span),
        Some(ArgSyntax::Dynamic(_)) | None => None,
    }
}

fn span_text(source: &str, span: vize_shared_lib::Span) -> Option<&str> {
    source.get(span.start as usize..span.end as usize)
}

/// Format a directive value expression.
pub(super) fn format_directive_value(
    name: &str,
    value: &str,
    options: &FormatOptions,
    vue_version: crate::VueVersion,
    attribute_depth: usize,
) -> (String, bool, bool) {
    // Embedded JavaScript formatters consume LF-delimited lines. A prior SFC
    // pass may have emitted the same attribute with lone CR terminators; feed
    // the parser the equivalent LF spelling so its wrap decision is stable.
    let normalized;
    let value = if options.end_of_line == crate::EndOfLine::Cr && value.contains('\r') {
        // A CRLF is one terminator, including inside template text.
        normalized = value.replace("\r\n", "\n").replace('\r', "\n");
        normalized.as_str()
    } else {
        value
    };
    let trimmed = script::trim_expression(value);
    if trimmed.is_empty() {
        return (value.to_compact_string(), false, false);
    }

    // Formatting a leading line comment as a standalone JS expression moves
    // it onto the opening quote and may rewrap the expression beneath it.
    // Keep the authored tokens and quote placement, but rederive same-line
    // continuations before the attribute and SFC printers add their depth.
    // Values starting on the following line remain verbatim (#6694).
    if trimmed.starts_with("//") && value.contains('\n') {
        let (value, indent) = reanchor_continuation_lines(value, options, Representation::Html);
        return (value, indent, false);
    }

    // v-for has special syntax: "(item, index) in items"
    if name == "v-for" {
        let formatted = if options.normalize_v_for_parens {
            format_v_for_with_parens(trimmed, true)
        } else {
            format_v_for_expression(trimmed)
        };
        return (formatted, false, false);
    }

    // The decoder's first guard returns None without an ampersand. Keep that
    // common case out of the out-of-line decoder, without changing its grammar.
    let decoded = if trimmed.as_bytes().contains(&b'&') {
        decode_expression_attribute_entities(trimmed)
    } else {
        None
    };
    let expression = decoded
        .as_ref()
        .map_or(trimmed, |value| value.code.as_str());

    // Vue 2 filters apply to interpolations and bound values, never events.
    if (name.starts_with(':') || name.starts_with("v-bind"))
        && let Some(formatted) =
            super::vue_filters::format_filter_expression(expression, options, vue_version, true)
    {
        let multiline = formatted.contains('\n');
        return (formatted, multiline, false);
    }

    // Try to format as JS expression via oxc_formatter
    match script::format_js_expression_in_attribute_with_layout(
        expression,
        options,
        attribute_depth,
        name,
        value,
        trimmed,
    ) {
        Some(formatted) if formatted.retained_bare_sequence => {
            // These authored bytes retain absolute source indentation. Rebase
            // code continuations before the attribute printer adds its depth.
            // The bare tag retains the exact decoded source bytes. Protect only
            // amp DATA produced by decoding before reanchor changes byte offsets.
            let code = encode_reference_data(
                formatted.code,
                decoded
                    .as_ref()
                    .map_or(&[], |value| value.amp_positions.as_slice()),
            );
            let (value, indent) =
                reanchor_continuation_lines(&code, options, Representation::JavaScript);
            (value, indent, false)
        }
        Some(formatted)
            if options.end_of_line != crate::EndOfLine::Cr
                && memchr::memchr2(b'&', b'\n', formatted.code.as_bytes()).is_none() =>
        {
            if script::printed_value_overflows(name, &formatted.code, options, attribute_depth)
                && let Some(standalone) = standalone::format(
                    (name, value, trimmed),
                    (options, vue_version, attribute_depth),
                )
            {
                return standalone;
            }
            // One scan proves both no reference and the original false LF
            // indentation flag. Preserve the complete line-ownership metadata.
            (formatted.code, false, formatted.owns_attribute_lines)
        }
        Some(formatted) => {
            if script::printed_value_overflows(name, &formatted.code, options, attribute_depth)
                && memchr::memchr2(b'\r', b'\n', formatted.code.as_bytes()).is_none()
                && let Some(standalone) = standalone::format(
                    (name, value, trimmed),
                    (options, vue_version, attribute_depth),
                )
            {
                return standalone;
            }
            // Without an actual printed ampersand, HTML cannot form a new
            // reference. Keep the common path out of the rare-path call and
            // its reference-position collection entirely.
            let formatted = if formatted.code.contains('&') {
                let Some(formatted) = entities::protect_formatted_reference_data(
                    formatted,
                    value,
                    options,
                    attribute_depth,
                    name,
                ) else {
                    let (value, indent) =
                        reanchor_continuation_lines(value, options, Representation::Html);
                    return (value, indent, false);
                };
                formatted
            } else {
                formatted
            };
            let indent_multiline_value = formatted.code.contains('\n')
                || (options.end_of_line == crate::EndOfLine::Cr && formatted.code.contains('\r'));
            (
                formatted.code,
                indent_multiline_value,
                formatted.owns_attribute_lines,
            )
        }
        None => {
            let (value, indent) = reanchor_continuation_lines(value, options, Representation::Html);
            (value, indent, false)
        }
    }
}

/// Re-derive the continuation indentation of a multi-line directive value the
/// expression formatter could not parse, or retained as authored bare sequence
/// bytes — a statement sequence such as `foo(1); bar(2)`, or comma expressions.
///
/// The value's own bytes are kept, but the leading whitespace of every
/// continuation line is rebuilt from the value's common indentation, so the
/// printed line is `attribute indent + one level + relative depth` whatever the
/// previous pass wrote. `write_rendered_attribute` then anchors those lines to
/// the attribute's depth, exactly like the lines a formatted expression
/// produces. Without the rebuild the value carries its absolute indentation and
/// the SFC indent step adds one more level on top of it, so the line drifts two
/// columns further on every `vize fmt` run (#3346).
///
/// A value whose first line is blank starts on the line *after* the attribute
/// name. `compute_raw_line_mask` keeps every line of that shape verbatim, so it
/// never receives SFC indentation and must not be re-anchored here.
pub(super) fn reanchor_continuation_lines(
    value: &str,
    options: &FormatOptions,
    representation: Representation,
) -> (String, bool) {
    // A lone CR ends a line like LF; the lines are rebuilt with LF below.
    let normalized;
    let value = if options.end_of_line == crate::EndOfLine::Cr && value.contains('\r') {
        normalized = value.replace("\r\n", "\n").replace('\r', "\n");
        normalized.as_str()
    } else {
        value
    };
    let Some(first_break) = value.find('\n') else {
        return (value.to_compact_string(), false);
    };
    let (first_line, rest) = (
        value.get(..first_break).unwrap_or_default(),
        value.get(first_break + 1..).unwrap_or_default(),
    );
    if first_line.trim().is_empty() {
        return (value.to_compact_string(), false);
    }

    let common_indent = common_continuation_indent(value, first_line, rest, representation);
    let indent = options.indent_string();
    let mut reanchored = String::with_capacity(value.len() + indent.len());
    reanchored.push_str(first_line);
    let mut state = ValueLines::new(value, representation);
    state.advance_line(first_line);
    for line in rest.split('\n') {
        let line = line.trim_end_matches('\r');
        if state.line_holds_code(line) {
            reanchored.push('\n');
            reanchored.push_str(&indent);
            reanchored.push_str(dedent(line, common_indent));
        } else if state.line_is_raw() {
            // Literal or escaped quoted-string continuation: these bytes
            // belong to the runtime value, so both printers keep them raw.
            reanchored.push('\n');
            reanchored.push_str(line);
        }
        // Anything else is a blank line outside a template literal: it holds
        // nothing to anchor and would print as bare indentation, so it is
        // dropped, exactly as a formatted expression comes back without it.
        state.advance_line(line);
    }
    (reanchored, true)
}

/// The narrowest indentation shared by the continuation lines that hold code,
/// which becomes the value's zero column when they are re-anchored.
fn common_continuation_indent(
    value: &str,
    first_line: &str,
    rest: &str,
    representation: Representation,
) -> usize {
    let mut state = ValueLines::new(value, representation);
    state.advance_line(first_line);
    let mut common: Option<usize> = None;
    for line in rest.split('\n') {
        let line = line.trim_end_matches('\r');
        if state.line_holds_code(line) {
            let width = blank_prefix_len(line);
            common = Some(common.map_or(width, |narrowest| narrowest.min(width)));
        }
        state.advance_line(line);
    }
    common.unwrap_or(0)
}

fn dedent(line: &str, columns: usize) -> &str {
    line.get(blank_prefix_len(line).min(columns)..)
        .unwrap_or_default()
}

fn blank_prefix_len(line: &str) -> usize {
    line.len() - line.trim_start_matches([' ', '\t']).len()
}

/// Format `v-for` expression: normalize spacing in `(item, index) in items`.
pub(crate) fn format_v_for_expression(expr: &str) -> String {
    format_v_for_with_parens(expr, false)
}

fn format_v_for_with_parens(expr: &str, normalize_parens: bool) -> String {
    // A single plain alias with canonical separator spacing prints identically
    // under both profiles. The collection is preserved, never formatted here.
    // This recognizes unchanged output, not language or native admission.
    if let Some((alias, tail)) = expr.split_once(' ')
        && is_simple_identifier(alias)
        && let Some(collection) = tail
            .strip_prefix("in ")
            .or_else(|| tail.strip_prefix("of "))
        && !collection.is_empty()
        && collection.trim() == collection
    {
        return expr.to_compact_string();
    }
    normalized_v_for(expr, normalize_parens).unwrap_or_else(|| expr.to_compact_string())
}

/// Only commas between complete retained parameters belong to layout. Nested
/// patterns, default expressions and literal bytes remain authored slices.
fn normalized_v_for(expr: &str, normalize_parens: bool) -> Option<String> {
    let allocator = Allocator::default();
    let source = EmbedSource::authored(expr, Span::new(0, expr.len().try_into().ok()?)).ok()?;
    let head = parse_vue_for_head_once(
        &allocator,
        Embed {
            // Match the existing formatter expression provider's TS superset.
            grammar: Grammar {
                lang: Lang::Ts,
                shape: Shape::ForHead,
            },
            source,
        },
    );
    let view = head.dense()?;
    // Parameter spans do not own trivia between parameters. Preserve comments
    // and any refused/partial syntax instead of deleting or guessing its bytes.
    if head.comments().next().is_some() {
        return None;
    }
    let (keyword, separator) = head.separator()?;
    let authored_aliases = expr.get(..separator.start as usize)?.trim();
    let parentheses =
        authored_aliases.starts_with('(') || (normalize_parens && view.parameters().len() > 1);
    let mut formatted = String::with_capacity(expr.len() + 2);
    if parentheses {
        formatted.push('(');
    }
    if parentheses {
        for (index, parameter) in view.parameters().iter().enumerate() {
            if index > 0 {
                formatted.push_str(", ");
            }
            let span = view.alias_authored_span(parameter.span).ok()?;
            formatted.push_str(expr.get(span.start as usize..span.end as usize)?);
        }
    } else {
        // The default profile retains unparenthesized alias spelling.
        formatted.push_str(authored_aliases);
    }
    if parentheses {
        formatted.push(')');
    }
    formatted.push_str(match keyword {
        ForKeyword::In => " in ",
        ForKeyword::Of => " of ",
    });
    formatted.push_str(view.collection_source().text().trim());
    Some(formatted)
}

/// Determine attribute priority based on custom attribute groups.
///
/// Each group in `groups` is a list of patterns. Groups are matched in order (index = priority).
/// Patterns: exact name (`id`), prefix glob (`v-*`, `:*`, `@*`), or `*` catch-all.
/// Unmatched attributes get priority `groups.len()` (last).
pub(crate) fn custom_attribute_priority(name: &str, groups: &[Vec<String>]) -> usize {
    for (i, group) in groups.iter().enumerate() {
        for pattern in group {
            if matches_attr_pattern(name, pattern) {
                return i;
            }
        }
    }
    groups.len()
}

/// Match an attribute name against a pattern.
///
/// - `*` matches everything
/// - `prefix*` matches names starting with `prefix`
/// - exact string matches the name exactly
pub(crate) fn matches_attr_pattern(name: &str, pattern: &str) -> bool {
    if pattern == "*" {
        return true;
    }
    if let Some(prefix) = pattern.strip_suffix('*') {
        return name.starts_with(prefix);
    }
    name == pattern
}

#[cfg(test)]
mod for_alias_tests {
    use super::{format_v_for_expression, format_v_for_with_parens};

    #[test]
    fn only_top_level_parameter_separators_change() {
        for (source, expected) in [
            ("(item,index) in items", "(item, index) in items"),
            ("item in items", "item in items"),
            ("item  in  items", "item in items"),
            ("item in ['a,b','c,d']", "item in ['a,b','c,d']"),
            ("item of nested('a,b','c,d')", "item of nested('a,b','c,d')"),
            (
                "({label = 'a,b'},index) in items",
                "({label = 'a,b'}, index) in items",
            ),
            (
                "([first = ['a,b','c,d']],index) of items",
                "([first = ['a,b','c,d']], index) of items",
            ),
            (
                "({entry: {label = `a,b`} = {}},index) in items",
                "({entry: {label = `a,b`} = {}}, index) in items",
            ),
            (
                "({label = /a,b/.source},index) in items",
                "({label = /a,b/.source}, index) in items",
            ),
        ] {
            let first = format_v_for_expression(source);
            assert_eq!(first, expected, "{source}");
            assert_eq!(format_v_for_expression(&first), first, "{source}");
        }
    }

    #[test]
    fn profile_parentheses_use_the_same_whole_parameters() {
        let source = "{label = 'a,b'},index in items";
        assert_eq!(format_v_for_expression(source), source);
        assert_eq!(
            format_v_for_with_parens(source, true),
            "({label = 'a,b'}, index) in items"
        );
        assert_eq!(
            format_v_for_with_parens("item in items", true),
            "item in items"
        );
        assert_eq!(
            format_v_for_with_parens("item of ['a,b','c,d']", true),
            "item of ['a,b','c,d']"
        );
    }

    #[test]
    fn comments_partial_and_sparse_heads_keep_all_authored_bytes() {
        for source in [
            "(item /*a,b*/,index) in items",
            "({label = 'a,b'},) in items",
            "(,index) in items",
            "(item,index in items",
            "(item,index) in items trailing",
        ] {
            assert_eq!(format_v_for_expression(source), source);
            assert_eq!(format_v_for_with_parens(source, true), source);
        }
    }
}
