//! Scoped CSS transformation.
//!
//! Applies Vue-style scoped CSS by adding attribute selectors (e.g., `[data-v-xxx]`)
//! to CSS selectors. Handles special pseudo-selectors: `:deep()`, `:slotted()`, `:global()`.

mod slotted;
mod where_selector;

use vize_carton::{Allocator, StringBuilder};

pub(super) use slotted::transform_slotted;
pub(super) use where_selector::add_scope_to_element;

use super::at_rule_blocks::{AtRuleBlocks, pending_descriptor};
use super::scoped_selector::split_before_trailing_universal_or_pseudo;
use super::string_body::StringBody;
use super::transform::find_matching_paren;

/// Apply scoped CSS transformation
pub(crate) fn apply_scoped_css<'a>(bump: &'a Allocator, css: &str, scope_id: &str) -> &'a str {
    // Build attr_selector: [scope_id]
    let mut attr_selector = StringBuilder::with_capacity_in(scope_id.len() + 2, bump);
    attr_selector.push('[');
    attr_selector.push_str(scope_id);
    attr_selector.push(']');
    let attr_selector = attr_selector.into_str();

    let mut output = StringBuilder::with_capacity_in(css.len() * 2, bump);
    let mut chars = css.char_indices().peekable();
    let mut in_selector = true;
    let mut string: Option<StringBody> = None;
    let mut in_comment = false;
    let mut brace_depth = 0u32;
    let mut last_selector_end = 0usize;
    let mut in_at_rule = false;
    let mut at_rules = AtRuleBlocks::default();
    let mut pending_keyframes = false;
    let mut keyframes_brace_depth: Option<u32> = None;

    while let Some((i, c)) = chars.next() {
        if in_comment {
            if c == '*'
                && let Some(&(_, '/')) = chars.peek()
            {
                chars.next();
                in_comment = false;
            }
            continue;
        }

        if let Some(body) = string {
            string = body.step(c);
            if !in_selector && !in_at_rule {
                output.push(c);
            }
            continue;
        }

        match c {
            '"' | '\'' => {
                string = Some(StringBody::open(c));
                if !in_selector && !in_at_rule {
                    output.push(c);
                }
            }
            '/' => {
                if let Some(&(_, '*')) = chars.peek() {
                    chars.next();
                    in_comment = true;
                } else if !in_selector && !in_at_rule {
                    output.push('/');
                }
            }
            '@' if in_selector => {
                in_at_rule = true;
                in_selector = false;
                // Look ahead to detect @keyframes (including vendor prefixes)
                let remaining = css.get(i + 1..).unwrap_or_default();
                pending_keyframes = remaining.starts_with("keyframes")
                    || remaining.starts_with("-webkit-keyframes")
                    || remaining.starts_with("-moz-keyframes")
                    || remaining.starts_with("-o-keyframes");
                // Don't output '@' — the entire at-rule header will be flushed
                // from the buffer when we encounter '{' or ';'
            }
            '@' => {
                // @ in non-selector context (e.g., CSS nesting @media inside a rule)
                output.push('@');
            }
            ';' if in_at_rule => {
                // Statement at-rule (e.g., @import, @charset, @namespace)
                // Flush the entire at-rule including the semicolon
                if let Some(stmt_str) = css.get(last_selector_end..=i).map(str::trim) {
                    output.push_str(stmt_str);
                }
                output.push('\n');
                in_at_rule = false;
                in_selector = true;
                pending_keyframes = false;
                last_selector_end = i + 1;
            }
            '{' => {
                brace_depth += 1;
                if in_at_rule {
                    in_at_rule = false;
                    // Flush the buffered at-rule header (e.g., "@media (--mobile)")
                    if let Some(at_rule_str) = css.get(last_selector_end..i).map(str::trim) {
                        output.push_str(at_rule_str);
                    }
                    output.push('{');
                    if pending_keyframes {
                        keyframes_brace_depth = Some(brace_depth);
                        pending_keyframes = false;
                    }
                    at_rules.open(brace_depth);
                    in_selector = true;
                    last_selector_end = i + 1;
                } else if keyframes_brace_depth.is_some_and(|d| brace_depth > d) {
                    // Inside @keyframes: output the stop name (from/to/0%/100%)
                    if let Some(kf_str) = css.get(last_selector_end..i).map(str::trim) {
                        output.push_str(kf_str);
                    }
                    output.push('{');
                    in_selector = false;
                    last_selector_end = i + 1;
                } else if in_selector
                    && (brace_depth == 1
                        || (at_rules.depth() > 0 && brace_depth > at_rules.depth()))
                {
                    // End of selector, apply scope
                    if let Some(selector_str) = css.get(last_selector_end..i) {
                        scope_selector_with_leading_comments(
                            &mut output,
                            selector_str,
                            attr_selector,
                        );
                    }
                    output.push('{');
                    in_selector = false;
                    last_selector_end = i + 1;
                } else {
                    output.push('{');
                }
            }
            '}' => {
                if in_selector && brace_depth > 0 {
                    let pending = css.get(last_selector_end..i).unwrap_or_default();
                    output.push_str(pending_descriptor(pending));
                }
                brace_depth = brace_depth.saturating_sub(1);
                output.push('}');
                if keyframes_brace_depth.is_some_and(|d| brace_depth < d) {
                    keyframes_brace_depth = None;
                }
                // The enclosing at-rule block, if any, is the innermost again.
                at_rules.close_to(brace_depth);
                if brace_depth == 0 {
                    in_selector = true;
                    last_selector_end = i + 1;
                } else if at_rules.depth() > 0 && brace_depth >= at_rules.depth() {
                    // Inside at-rule, back to selector mode for next rule
                    in_selector = true;
                    last_selector_end = i + 1;
                }
            }
            ';' if in_selector && brace_depth > 0 => {
                // A descriptor of the open at-rule block (`@font-face`): verbatim.
                output.push_str(css.get(last_selector_end..=i).unwrap_or_default());
                last_selector_end = i + 1;
            }
            _ if in_selector || in_at_rule => {
                // Still building selector or at-rule header, don't output yet
            }
            _ => {
                output.push(c);
            }
        }
    }

    // Handle any remaining content
    if in_selector && let Some(rest) = css.get(last_selector_end..) {
        output.push_str(rest);
    }

    output.into_str()
}

/// Add scope to selector text while preserving leading CSS comments verbatim.
fn scope_selector_with_leading_comments(
    out: &mut StringBuilder<'_>,
    selector: &str,
    attr_selector: &str,
) {
    let Some(prefix_end) = leading_css_comment_trivia_end(selector) else {
        scope_selector(out, selector.trim(), attr_selector);
        return;
    };

    let (prefix, selector_body) = selector
        .split_at_checked(prefix_end)
        .unwrap_or((selector, ""));
    out.push_str(prefix);

    let selector_body = selector_body.trim();
    if !selector_body.is_empty() {
        scope_selector(out, selector_body, attr_selector);
    }
}

fn leading_css_comment_trivia_end(value: &str) -> Option<usize> {
    let mut cursor = 0usize;
    let mut found_comment = false;

    loop {
        let ws_end = value
            .get(cursor..)?
            .char_indices()
            .find(|(_, char)| !char.is_whitespace())
            .map_or(value.len(), |(index, _)| cursor + index);
        cursor = ws_end;

        let Some(comment) = value.get(cursor..).and_then(|tail| tail.strip_prefix("/*")) else {
            return found_comment.then_some(cursor);
        };

        found_comment = true;
        let Some(end) = comment.find("*/") else {
            return Some(value.len());
        };
        cursor += 2 + end + 2;
    }
}

/// Add scope attribute to a selector
fn scope_selector(out: &mut StringBuilder<'_>, selector: &str, attr_selector: &str) {
    if selector.is_empty() {
        return;
    }

    // Handle at-rules that don't have selectors
    if selector.starts_with('@') {
        out.push_str(selector);
        return;
    }

    if let Some(scoped) = crate::vite_plugin::scope_functional_list(selector, attr_selector) {
        out.push_str(&scoped);
        return;
    }

    // Handle multiple selectors separated by top-level commas. Commas inside
    // functional pseudo-class arguments belong to the same selector.
    let mut first = true;
    for part in split_top_level_commas(selector) {
        if !first {
            out.push_str(", ");
        }
        first = false;
        scope_single_selector(out, part.trim(), attr_selector);
    }
}

fn split_top_level_commas(s: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let mut depth: i32 = 0;
    let mut last = 0;

    for (i, byte) in s.bytes().enumerate() {
        match byte {
            b'(' | b'[' => depth += 1,
            b')' | b']' => depth -= 1,
            b',' if depth == 0 => {
                out.push(s.get(last..i).unwrap_or_default());
                last = i + 1;
            }
            _ => {}
        }
    }

    out.push(s.get(last..).unwrap_or_default());
    out
}

/// Add scope attribute to a single selector
fn scope_single_selector(out: &mut StringBuilder<'_>, selector: &str, attr_selector: &str) {
    if selector.is_empty() {
        return;
    }

    // Handle :deep(), :slotted(), :global()
    if let Some(pos) = selector.find(":deep(") {
        transform_deep(out, selector, pos, attr_selector);
        return;
    }

    if let Some(pos) = selector.find(":slotted(") {
        transform_slotted(out, selector, pos, attr_selector);
        return;
    }

    if let Some(pos) = selector.find(":global(") {
        transform_global(out, selector, pos);
        return;
    }

    if let Some((prefix, boundary, suffix)) = split_before_trailing_universal_or_pseudo(selector) {
        if suffix.starts_with(":where(")
            && let Some(scoped) = crate::style::scope_bare_where(suffix, attr_selector)
        {
            out.push_str(prefix);
            out.push_str(boundary);
            out.push_str(&scoped);
            return;
        }
        scope_single_selector(out, prefix.trim_end(), attr_selector);
        out.push_str(boundary);
        out.push_str(suffix.trim_start());
        return;
    }

    // Find the last top-level compound selector to append the attribute.
    let parts: Vec<&str> = split_top_level_whitespace(selector);
    // Add scope to the last part
    let Some((last, leading)) = parts.split_last() else {
        out.push_str(selector);
        return;
    };
    for part in leading {
        out.push_str(part);
        out.push(' ');
    }
    add_scope_to_element(out, last, attr_selector);
}

fn split_top_level_whitespace(s: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let mut depth: i32 = 0;
    let mut start: Option<usize> = None;

    for (i, byte) in s.bytes().enumerate() {
        match byte {
            b'(' | b'[' => {
                if start.is_none() {
                    start = Some(i);
                }
                depth += 1;
            }
            b')' | b']' => {
                depth -= 1;
            }
            b' ' | b'\t' | b'\n' | b'\r' if depth == 0 => {
                if let Some(part) = start.take().and_then(|start_pos| s.get(start_pos..i)) {
                    out.push(part);
                }
            }
            _ => {
                if start.is_none() {
                    start = Some(i);
                }
            }
        }
    }

    if let Some(part) = start.and_then(|start_pos| s.get(start_pos..)) {
        out.push(part);
    }

    out
}

/// Transform :deep() to descendant selector
pub(super) fn transform_deep(
    out: &mut StringBuilder<'_>,
    selector: &str,
    start: usize,
    attr_selector: &str,
) {
    if let Some((before, inner, rest)) = split_pseudo_function(selector, start, ":deep(") {
        push_deep_scope_prefix(out, before, attr_selector);
        out.push(' ');
        out.push_str(inner);
        out.push_str(rest);
    } else {
        out.push_str(selector);
    }
}

fn push_deep_scope_prefix(out: &mut StringBuilder<'_>, before: &str, attr_selector: &str) {
    let before = before.trim_end();
    if before.is_empty() {
        out.push_str(attr_selector);
        return;
    }

    let Some(combinator_start) = trailing_combinator_start(before) else {
        scope_single_selector(out, before.trim(), attr_selector);
        return;
    };

    let Some((target, combinator)) = before.split_at_checked(combinator_start) else {
        scope_single_selector(out, before.trim(), attr_selector);
        return;
    };
    let target = target.trim_end();
    if target.is_empty() {
        out.push_str(attr_selector);
        out.push_str(combinator);
        return;
    }

    scope_single_selector(out, target, attr_selector);
    out.push_str(before.get(target.len()..).unwrap_or_default());
}

fn trailing_combinator_start(value: &str) -> Option<usize> {
    let bytes = value.as_bytes();
    match bytes {
        [.., b'|', b'|'] => Some(bytes.len() - 2),
        [.., b'>' | b'+' | b'~'] => Some(bytes.len() - 1),
        _ => None,
    }
}

/// Transform :global() to unscoped
pub(super) fn transform_global(out: &mut StringBuilder<'_>, selector: &str, start: usize) {
    if let Some((_, inner, _)) = split_pseudo_function(selector, start, ":global(") {
        out.push_str(inner);
    } else {
        out.push_str(selector);
    }
}

/// Split `selector` around the pseudo function `marker` found at `start`:
/// the text before it, its parenthesised argument, and the text after the
/// matching `)`. `None` when the argument is unterminated.
pub(super) fn split_pseudo_function<'s>(
    selector: &'s str,
    start: usize,
    marker: &str,
) -> Option<(&'s str, &'s str, &'s str)> {
    let (before, pseudo) = selector.split_at_checked(start)?;
    let after = pseudo.get(marker.len()..)?;
    let end = find_matching_paren(after)?;
    let (inner, rest) = after.split_at_checked(end)?;
    Some((before, inner, rest.get(1..)?))
}
