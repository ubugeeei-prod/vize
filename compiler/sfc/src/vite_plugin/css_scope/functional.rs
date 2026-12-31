//! A deep boundary belongs to its selector branch. Looking for the first
//! marker in the whole rule would consume a prefix with an unclosed function.
use super::{
    PseudoFunction, Scanner, add_scope_before_trailing_combinator, add_scope_to_selector_end,
    attribute::only_pseudos_and_combinators, find_pseudo_function_any, find_pseudo_function_from,
    push_scope_attr, scope_selector_list, scope_simple_selector, split_selector_list,
    unwrap_deep_selectors,
};
use vize_carton::{Allocator, SmallVec, String};

const CONTAINERS: &[&str] = &[":is(", ":where(", ":has(", ":not("];
const DEEP: &[&str] = &[":deep(", "::v-deep(", "::deep("];

/// Share the selector pass without switching the printer for other rules in
/// the same style block. Both flat printers pass a bracketed scope attribute.
pub(crate) fn scope_functional_list(selector: &str, attr: &str) -> Option<String> {
    if !selector.contains("deep(") || !CONTAINERS.iter().any(|name| selector.contains(name)) {
        return None;
    }
    let id = attr.strip_prefix('[')?.strip_suffix(']')?;
    Some(scope_selector_list(selector, id))
}

/// Return the function containing a deep boundary and the end of the
/// first top-level :is() or :where() that precedes it, if any.
fn deep_container(selector: &str) -> Option<(PseudoFunction, Option<usize>)> {
    let mut anchor = None;
    let mut scanner = Scanner::new(selector, 0);
    let mut depth = 0usize;
    while let Some(i) = scanner.next_syntax_index() {
        if depth == 0
            && matches!(selector.as_bytes().get(i), Some(b'>' | b'/' | b':'))
            && super::legacy_deep::is_marker_at(selector, i)
        {
            return None;
        }
        match selector.as_bytes().get(i) {
            Some(b'(') => depth += 1,
            Some(b')') => depth = depth.saturating_sub(1),
            Some(b':') if depth == 0 => {
                let tail = selector.get(i..)?;
                // In :deep(:is(...)) the entire argument is already unscoped.
                if DEEP.iter().any(|marker| tail.starts_with(marker)) {
                    return None;
                }
                if let Some(marker) = CONTAINERS.iter().find(|marker| tail.starts_with(**marker)) {
                    let function = find_pseudo_function_from(selector, marker, i)?;
                    if find_pseudo_function_any(function.parts(selector).1, DEEP).is_some() {
                        return Some((function, anchor));
                    }
                    if anchor.is_none() && matches!(*marker, ":is(" | ":where(") {
                        anchor = Some(function.end);
                    }
                }
            }
            _ => {}
        }
    }
    None
}

// Even with a scope anchor outside the function, .a:deep(.b) has a
// descendant boundary. Unwrapping the parentheses alone would give .a.b.
fn push_inherited(target: &mut String, mut selector: &str, id: &str) {
    let mut output = String::default();
    while let Some(deep) = find_pseudo_function_any(
        selector,
        &[
            ":deep(",
            "::v-deep(",
            "::deep(",
            ":slotted(",
            "::v-slotted(",
        ],
    ) {
        let (before, inner, after) = deep.parts(selector);
        output.push_str(before);
        // A suffix can start with :deep() directly after the closing ')'.
        let left = if output.is_empty() {
            target.as_str()
        } else {
            output.as_str()
        };
        if !left.is_empty() && !left.ends_with(['(', ',', ' ', '\n', '\t', '\r']) {
            output.push(' ');
        }
        if selector
            .get(deep.start..deep.inner_start)
            .is_some_and(|name| name.ends_with("slotted("))
        {
            super::slotted::push_slotted_target(&mut output, inner, id);
        } else {
            output.push_str(inner);
        }
        selector = after;
    }
    output.push_str(selector);
    target.push_str(&unwrap_deep_selectors(&output));
}

// Only an outer global replaces the entire selector. A global in a list
// belongs to that branch and will be handled when the branch is visited.
fn outer_global(selector: &str) -> Option<&str> {
    if !selector.contains("global(") {
        return None;
    }
    let mut scanner = Scanner::new(selector, 0);
    let mut depth = 0usize;
    while let Some(index) = scanner.next_syntax_index() {
        match selector.as_bytes().get(index) {
            Some(b'(') => depth += 1,
            Some(b')') => depth = depth.saturating_sub(1),
            Some(b':') if depth == 0 => {
                let tail = selector.get(index..)?;
                for marker in ["::v-global(", ":global("] {
                    if tail.starts_with(marker) {
                        return Some(
                            find_pseudo_function_from(selector, marker, index)?
                                .parts(selector)
                                .1,
                        );
                    }
                }
            }
            _ => {}
        }
    }
    None
}

// Process nested selector lists with an explicit stack. This keeps the call
// stack bounded without returning unscoped CSS for deeply nested input.
enum Step<'a> {
    Scope(&'a str),
    Text(&'a str),
    Inherited(&'a str),
}

pub(super) fn scope_branch(selector: &str, id: &str) -> String {
    if !selector.contains("deep(") {
        return scope_simple_selector(selector, id);
    }
    let mut output = String::with_capacity(selector.len() + id.len() + 2);
    let scratch = Allocator::new();
    let mut pending = SmallVec::<[Step<'_>; 8]>::new();
    pending.push(Step::Scope(selector));
    while let Some(step) = pending.pop() {
        match step {
            Step::Scope(branch) => expand(branch, id, &mut output, &mut pending, &scratch),
            Step::Text(text) => output.push_str(text),
            Step::Inherited(text) => push_inherited(&mut output, text, id),
        }
    }
    output
}

fn expand<'a>(
    selector: &'a str,
    id: &str,
    output: &mut String,
    pending: &mut SmallVec<[Step<'a>; 8]>,
    scratch: &'a Allocator,
) {
    if let Some(global) = outer_global(selector) {
        output.push_str(global);
        return;
    }
    let Some((function, anchor)) = deep_container(selector) else {
        output.push_str(&scope_simple_selector(selector, id));
        return;
    };
    let (before, inner, after) = function.parts(selector);
    let marker = selector
        .get(function.start..function.inner_start)
        .unwrap_or_default();
    let branches = split_selector_list(inner);
    let has_compound = !only_pseudos_and_combinators(before);
    let anchored = has_compound || anchor.is_some();
    let mixed_tail = !anchored
        && !after.is_empty()
        && branches
            .iter()
            .any(|branch| find_pseudo_function_any(branch, DEEP).is_none());
    if mixed_tail && marker == ":not(" {
        // Splitting a negation would turn an intersection into a union.
        output.push_str(&add_scope_to_selector_end(selector, id));
        return;
    }
    if has_compound {
        let prefix = before.trim_end();
        output.push_str(&add_scope_before_trailing_combinator(prefix, id));
        output.push_str(before.get(prefix.len()..).unwrap_or_default());
    } else if let Some((head, tail)) = anchor.and_then(|end| before.split_at_checked(end)) {
        // The earlier function itself owns this scope. Moving the attribute
        // inside :where() would drop its specificity.
        output.push_str(head);
        push_scope_attr(output, id);
        output.push_str(tail);
    } else if !mixed_tail {
        output.push_str(before);
    }
    if !mixed_tail {
        output.push_str(marker);
        pending.push(Step::Inherited(after));
        pending.push(Step::Text(")"));
    }
    for (i, branch) in branches.iter().enumerate().rev() {
        let branch = branch.trim();
        if mixed_tail {
            // A local branch transfers scope to the tail. Keep the wrapper
            // around each branch to retain :where() specificity.
            if find_pseudo_function_any(branch, DEEP).is_none() {
                // The tail can have its own deep or slotted boundary. Revisit
                // the shorter selector on the same stack, just as Vue does.
                let local = scratch.alloc_concat_strs_array([before, marker, branch, ")", after]);
                pending.push(Step::Scope(local));
            } else {
                pending.push(Step::Inherited(after));
                pending.push(Step::Text(")"));
                pending.push(Step::Scope(branch));
                pending.push(Step::Text(marker));
                pending.push(Step::Text(before));
            }
        } else if anchored {
            pending.push(Step::Inherited(branch));
        } else {
            pending.push(Step::Scope(branch));
        }
        if i != 0 {
            pending.push(Step::Text(", "));
        }
    }
}
