//! Whitespace condensing logic for the parser.
//!
//! Implements the `condense` whitespace strategy which removes or condenses
//! whitespace-only text nodes between elements and collapses runs of
//! whitespace inside mixed text nodes, matching `@vue/compiler-sfc`. Vue's
//! whitespace alphabet is the ASCII set `[ \t\n\f\r]`, so this module uses
//! `is_vue_whitespace` rather than the full-Unicode `char::is_whitespace`.

use vize_ast::{ElementNode, ElementType, PropNode, TemplateChildNode};
use vize_ir_l1::markup::Namespace;
use vize_shared_lib::{Allocator, StringBuilder, Vec, ensure_sufficient_stack};

/// Per Vue: only `[ \t\n\f\r]` is whitespace for the condense strategy.
#[inline]
fn is_vue_whitespace(c: char) -> bool {
    matches!(c, ' ' | '\t' | '\n' | '\u{000C}' | '\r')
}

/// Collapse every maximal run of `[ \t\n\f\r]` in `text` to a single U+0020.
///
/// Returns `None` when the text already satisfies the condense strategy, so
/// the untouched node keeps borrowing the template source.
///
/// Vue 2 line-break migration keeps one authored break that condense would
/// turn into a trailing space. A break between an interpolation and the next
/// node is its own whitespace text and is handled above; a break after static
/// text is folded into that text node, so the same replacement happens here.
fn condense_internal_whitespace<'a>(
    allocator: &'a Allocator,
    text: &str,
    legacy_line_breaks: bool,
) -> Option<&'a str> {
    let needs_condense = {
        let mut prev_ws = false;
        let mut any_run = false;
        let mut has_non_space_ws = false;
        for c in text.chars() {
            if is_vue_whitespace(c) {
                if prev_ws {
                    any_run = true;
                }
                if c != ' ' {
                    has_non_space_ws = true;
                }
                prev_ws = true;
            } else {
                prev_ws = false;
            }
        }
        any_run || has_non_space_ws
    };

    if !needs_condense {
        return None;
    }

    let mut out = StringBuilder::with_capacity_in(text.len(), allocator);
    let mut prev_ws = false;
    for c in text.chars() {
        if is_vue_whitespace(c) {
            if !prev_ws {
                out.push(' ');
                prev_ws = true;
            }
        } else {
            out.push(c);
            prev_ws = false;
        }
    }
    let condensed = out.into_str();
    if legacy_line_breaks
        && trailing_whitespace_has_line_break(text)
        && let Some(without_trailing_space) = condensed.strip_suffix(' ')
    {
        let mut rewritten = StringBuilder::with_capacity_in(condensed.len(), allocator);
        rewritten.push_str(without_trailing_space);
        rewritten.push('\n');
        return Some(rewritten.into_str());
    }
    Some(condensed)
}

/// Condense whitespace in children
///
/// Tokenizing is iterative — the parser keeps its own open-element stack — but
/// this post-pass walks the finished tree with the call stack, so it is the one
/// place where parsing costs a frame per nesting level. Its descent is therefore
/// guarded (`vize_shared_lib::recursion`).
pub(super) fn condense_whitespace<'a>(
    allocator: &'a Allocator,
    children: &mut Vec<'a, TemplateChildNode<'a>>,
    is_pre_tag: fn(&str) -> bool,
) {
    condense_whitespace_in(
        allocator,
        children,
        is_pre_tag,
        super::current_legacy_line_breaks(),
    );
}

fn condense_whitespace_in<'a>(
    allocator: &'a Allocator,
    children: &mut Vec<'a, TemplateChildNode<'a>>,
    is_pre_tag: fn(&str) -> bool,
    legacy_line_breaks: bool,
) {
    // First pass: remove leading whitespace-only text nodes
    while children.first().is_some_and(is_whitespace_text) {
        children.remove(0);
    }

    // Remove trailing whitespace-only text nodes
    while children.last().is_some_and(is_whitespace_text) {
        children.pop();
    }

    let mut i = 0;
    while let Some(child) = children.get(i) {
        let action = if is_whitespace_text(child) {
            let mut run_end = i + 1;
            let mut has_newline = whitespace_has_newline(child);
            while let Some(next) = children
                .get(run_end)
                .filter(|next| is_whitespace_text(next))
            {
                has_newline |= whitespace_has_newline(next);
                run_end += 1;
            }

            let before = children.get(..i).unwrap_or_default();
            let after = children.get(run_end..).unwrap_or_default();
            let prev = before.iter().rev().find(|node| !is_whitespace_text(node));
            let next = after.iter().find(|node| !is_whitespace_text(node));
            let prev_is_text = prev.is_some_and(is_text_like);
            let next_is_text = next.is_some_and(is_text_like);
            // Vue removes whitespace adjoining a comment and another comment
            // or element even without a newline. A retained space becomes a
            // real Text VNode and prevents single-root attribute fallthrough.
            let beside_comment = matches!(
                (prev, next),
                (
                    Some(TemplateChildNode::Comment(_)),
                    Some(TemplateChildNode::Comment(_) | TemplateChildNode::Element(_))
                ) | (
                    Some(TemplateChildNode::Element(_)),
                    Some(TemplateChildNode::Comment(_))
                )
            );

            if beside_comment || (!prev_is_text && !next_is_text && has_newline) {
                WhitespaceAction::Remove(run_end - i)
            } else {
                WhitespaceAction::Condense(
                    run_end - i,
                    legacy_line_breaks && prev_is_text && has_newline,
                )
            }
        } else {
            WhitespaceAction::Keep
        };

        match action {
            WhitespaceAction::Remove(len) => {
                for _ in 0..len {
                    children.remove(i);
                }
                continue;
            }
            WhitespaceAction::Condense(len, keep_line_break) => {
                // The migration mode keeps the segment break that Vue 3's
                // default condense strategy would turn into one space.
                if let Some(TemplateChildNode::Text(text)) = children.get_mut(i) {
                    text.content = if keep_line_break { "\n" } else { " " };
                }
                for _ in 1..len {
                    children.remove(i + 1);
                }
            }
            WhitespaceAction::Keep => {
                // For mixed-content text nodes (text + whitespace runs),
                // collapse internal whitespace runs to a single U+0020 too,
                // matching Vue's `condense` strategy. Without this `x   y\n
                // z` would keep its raw whitespace and diverge from
                // `@vue/compiler-sfc`. (#960)
                if let Some(TemplateChildNode::Text(text)) = children.get_mut(i)
                    && let Some(condensed) =
                        condense_internal_whitespace(allocator, text.content, legacy_line_breaks)
                {
                    text.content = condensed;
                }
            }
        }

        // Recurse into elements
        if let Some(TemplateChildNode::Element(el)) = children.get_mut(i) {
            ignore_first_newline(el);
            if el.ns == Namespace::Html && is_pre_tag(el.tag) {
                ensure_sufficient_stack(|| normalize_pre_newlines(allocator, &mut el.children));
            } else if el.ns == Namespace::Html && el.tag == "textarea" {
                // RCDATA keeps the remaining text, including a second newline.
            } else {
                ensure_sufficient_stack(|| {
                    condense_whitespace_in(
                        allocator,
                        &mut el.children,
                        is_pre_tag,
                        legacy_line_breaks,
                    )
                });
            }
        }

        i += 1;
    }
}

/// Vue's `preserve` mode keeps mixed text verbatim, but still drops leading
/// and trailing whitespace-only children and normalizes whitespace-only nodes
/// between meaningful siblings to one space. `<pre>` keeps its whitespace
/// except that Vue normalizes CRLF line endings to LF.
pub(super) fn preserve_whitespace<'a>(
    allocator: &'a Allocator,
    children: &mut Vec<'a, TemplateChildNode<'a>>,
    is_pre_tag: fn(&str) -> bool,
) {
    if super::current_vue2_preserve() {
        preserve_whitespace_vue2(allocator, children, is_pre_tag);
        return;
    }
    while children.first().is_some_and(is_whitespace_text) {
        children.remove(0);
    }
    while children.last().is_some_and(is_whitespace_text) {
        children.pop();
    }
    for child in children.iter_mut() {
        match child {
            TemplateChildNode::Text(text) if text.content.chars().all(is_vue_whitespace) => {
                text.content = " ";
            }
            TemplateChildNode::Element(element) => {
                ignore_first_newline(element);
                if element.ns == Namespace::Html && is_pre_tag(element.tag) {
                    ensure_sufficient_stack(|| {
                        normalize_pre_newlines(allocator, &mut element.children)
                    });
                } else if element.ns != Namespace::Html || element.tag != "textarea" {
                    ensure_sufficient_stack(|| {
                        preserve_whitespace(allocator, &mut element.children, is_pre_tag)
                    });
                }
            }
            _ => {}
        }
    }
}

/// Vue 2.7's `preserve`. Vue 2 parses a run of text and interpolations as one
/// text node, so a run that holds an interpolation or any non-whitespace text
/// keeps every whitespace character as written, including at the start or end
/// of an element. A run that is only whitespace sits between elements: it is
/// dropped at either edge of the child list and condensed to one space
/// elsewhere. `<pre>` and `<textarea>` keep their content (#8259).
fn preserve_whitespace_vue2<'a>(
    allocator: &'a Allocator,
    children: &mut Vec<'a, TemplateChildNode<'a>>,
    is_pre_tag: fn(&str) -> bool,
) {
    let mut start = 0;
    while start < children.len() {
        if !children.get(start).is_some_and(is_text_run_member) {
            if let Some(TemplateChildNode::Element(element)) = children.get_mut(start) {
                ignore_first_newline(element);
                if element.ns == Namespace::Html && is_pre_tag(element.tag) {
                    ensure_sufficient_stack(|| {
                        normalize_pre_newlines(allocator, &mut element.children)
                    });
                } else if element.ns != Namespace::Html || element.tag != "textarea" {
                    ensure_sufficient_stack(|| {
                        preserve_whitespace_vue2(allocator, &mut element.children, is_pre_tag)
                    });
                    if element.tag_type == ElementType::Component {
                        drop_default_slot_tail_before_named_slots(&mut element.children);
                    }
                }
            }
            start += 1;
            continue;
        }
        let mut end = start + 1;
        while children.get(end).is_some_and(is_text_run_member)
            && children
                .get(end.saturating_sub(1))
                .zip(children.get(end))
                .is_some_and(|(previous, next)| text_run_members_are_contiguous(previous, next))
        {
            end += 1;
        }
        let whitespace_only = children
            .get(start..end)
            .unwrap_or_default()
            .iter()
            .all(is_whitespace_text);
        if !whitespace_only {
            start = end;
            continue;
        }
        if start == 0 || end == children.len() {
            for _ in start..end {
                children.remove(start);
            }
            if let Some(previous_run_start) = text_run_start_before(children, start) {
                start = previous_run_start;
            }
            continue;
        }
        if text_run_start_before(children, start).is_some_and(|previous_start| {
            children
                .get(previous_start..start)
                .unwrap_or_default()
                .iter()
                .all(is_whitespace_text)
        }) {
            for _ in start..end {
                children.remove(start);
            }
            continue;
        }
        if let Some(TemplateChildNode::Text(text)) = children.get_mut(start) {
            text.content = " ";
        }
        for _ in start + 1..end {
            children.remove(start + 1);
        }
        start += 1;
    }
}

/// Vue 2 extracts named-slot templates before it drops trailing whitespace
/// from the remaining default-slot children. Once a component's final children
/// are only whitespace and named-slot templates, those whitespace nodes are a
/// default-slot tail and must be removed.
fn drop_default_slot_tail_before_named_slots(children: &mut Vec<'_, TemplateChildNode<'_>>) {
    let mut suffix_start = children.len();
    let mut has_named_slot = false;
    while let Some(child) = suffix_start.checked_sub(1).and_then(|i| children.get(i)) {
        if is_named_slot_template(child) {
            has_named_slot = true;
            suffix_start -= 1;
        } else if let Some(run_start) = text_run_start_before(children, suffix_start)
            && children
                .get(run_start..suffix_start)
                .unwrap_or_default()
                .iter()
                .all(is_whitespace_text)
        {
            suffix_start = run_start;
        } else {
            break;
        }
    }
    if !has_named_slot {
        return;
    }
    let mut index = suffix_start;
    while index < children.len() {
        if children.get(index).is_some_and(is_whitespace_text) {
            children.remove(index);
        } else {
            index += 1;
        }
    }
}

fn is_named_slot_template(child: &TemplateChildNode<'_>) -> bool {
    let TemplateChildNode::Element(element) = child else {
        return false;
    };
    element.tag == "template"
        && element
            .props
            .iter()
            .any(|prop| matches!(prop, PropNode::Directive(directive) if directive.name == "slot"))
}

/// Vue 2 merges adjacent text and interpolations into a single text node.
fn is_text_run_member(child: &TemplateChildNode<'_>) -> bool {
    matches!(
        child,
        TemplateChildNode::Text(_) | TemplateChildNode::Interpolation(_)
    )
}

/// Start of the contiguous Vue 2 text run immediately before `end`.
fn text_run_start_before(children: &[TemplateChildNode<'_>], end: usize) -> Option<usize> {
    let mut start = end.checked_sub(1)?;
    children
        .get(start)
        .filter(|child| is_text_run_member(child))?;
    while start > 0
        && children
            .get(start - 1)
            .zip(children.get(start))
            .is_some_and(|(previous, next)| {
                is_text_run_member(previous)
                    && is_text_run_member(next)
                    && text_run_members_are_contiguous(previous, next)
            })
    {
        start -= 1;
    }
    Some(start)
}

/// Consecutive text-like nodes belong to the same Vue 2 text run only when
/// their authored spans touch. A removed comment leaves a source gap even
/// though it has no public AST node.
fn text_run_members_are_contiguous(
    previous: &TemplateChildNode<'_>,
    next: &TemplateChildNode<'_>,
) -> bool {
    fn span(child: &TemplateChildNode<'_>) -> Option<vize_shared_lib::Span> {
        match child {
            TemplateChildNode::Text(text) => Some(text.loc.span),
            TemplateChildNode::Interpolation(interpolation) => Some(interpolation.loc.span),
            _ => None,
        }
    }

    span(previous)
        .zip(span(next))
        .is_some_and(|(previous, next)| previous.end == next.start)
}

/// Vue normalizes Windows line endings in text nodes throughout `<pre>`,
/// including descendants, without condensing or dropping their whitespace.
fn normalize_pre_newlines<'a>(
    allocator: &'a Allocator,
    children: &mut Vec<'a, TemplateChildNode<'a>>,
) {
    for child in children.iter_mut() {
        match child {
            TemplateChildNode::Text(text) if text.content.contains("\r\n") => {
                text.content = allocator.alloc_str(&text.content.replace("\r\n", "\n"));
            }
            TemplateChildNode::Element(element) => {
                ignore_first_newline(element);
                if element.ns != Namespace::Html || element.tag != "textarea" {
                    ensure_sufficient_stack(|| {
                        normalize_pre_newlines(allocator, &mut element.children)
                    });
                }
            }
            _ => {}
        }
    }
}

/// HTML's leading-newline rule applies to the first decoded text child only.
/// Keep its authored location: entities and CRLF can have different byte widths.
fn ignore_first_newline(element: &mut ElementNode<'_>) {
    if element.ns == Namespace::Html
        && matches!(element.tag, "pre" | "textarea")
        && let Some(TemplateChildNode::Text(text)) = element.children.first_mut()
    {
        text.content = text
            .content
            .strip_prefix("\r\n")
            .or_else(|| text.content.strip_prefix('\n'))
            .unwrap_or(text.content);
    }
}

#[inline]
fn is_whitespace_text(child: &TemplateChildNode<'_>) -> bool {
    // Every Vue whitespace character is ASCII; a non-ASCII UTF-8 byte cannot match.
    matches!(
        child,
        TemplateChildNode::Text(text) if text.content.bytes().all(|byte| {
            matches!(byte, b' ' | b'\t' | b'\n' | b'\x0C' | b'\r')
        })
    )
}

#[inline]
fn whitespace_has_newline(child: &TemplateChildNode<'_>) -> bool {
    matches!(
        child,
        TemplateChildNode::Text(text) if text.content.contains('\n') || text.content.contains('\r')
    )
}

/// The text's own trailing `[ \t\n\f\r]` run contains a line break.
fn trailing_whitespace_has_line_break(text: &str) -> bool {
    text.chars()
        .rev()
        .take_while(|character| is_vue_whitespace(*character))
        .any(|character| character == '\n' || character == '\r')
}

#[inline]
fn is_text_like(child: &TemplateChildNode<'_>) -> bool {
    match child {
        TemplateChildNode::Interpolation(_) => true,
        TemplateChildNode::Text(text) => !text.content.chars().all(is_vue_whitespace),
        _ => false,
    }
}

/// Action to take for a whitespace-only text node during condensing
enum WhitespaceAction {
    /// Keep the node as-is
    Keep,
    /// Remove the node entirely
    Remove(usize),
    /// Condense a run to a single space, or a migration line break.
    Condense(usize, bool),
}

#[cfg(test)]
mod tests;
