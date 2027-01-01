//! A deep boundary belongs to its selector branch. Looking for the first
//! marker in the whole rule would consume a prefix with an unclosed function.
use super::{
    PseudoFunction, Scanner, add_scope_before_trailing_combinator, add_scope_to_selector_end,
    attribute::only_pseudos_and_combinators, find_pseudo_function_any, find_pseudo_function_from,
    legacy_deep, push_scope_attr, scope_selector_list, scope_simple_selector, split_selector_list,
    unwrap_deep_selectors,
};
use vize_carton::{Allocator, SmallVec, String};

const CONTAINERS: &[&str] = &[":is(", ":where(", ":has(", ":not("];
const DEEP: &[&str] = &[":deep(", "::v-deep(", "::deep("];

fn may_have_deep(selector: &str) -> bool {
    selector.contains("deep(")
        || selector.contains(">>>")
        || selector.contains("/deep/")
        || selector.contains("::v-deep")
}

fn has_deep(selector: &str) -> bool {
    may_have_deep(selector)
        && (find_pseudo_function_any(selector, DEEP).is_some()
            || legacy_deep::contains_marker(selector))
}

/// Share the selector pass without switching the printer for other rules in
/// the same style block. Both flat printers pass a bracketed scope attribute.
pub(crate) fn scope_functional_list(selector: &str, attr: &str) -> Option<String> {
    if !may_have_deep(selector) || !CONTAINERS.iter().any(|name| selector.contains(name)) {
        return None;
    }
    let id = attr.strip_prefix('[')?.strip_suffix(']')?;
    Some(scope_selector_list(selector, id))
}

// Quoted contents, escaped characters, attributes and nested pseudo arguments
// cannot establish a boundary for the enclosing selector.
pub(super) fn outer_markers(selector: &str) -> impl Iterator<Item = (usize, &str)> {
    let mut scanner = Scanner::new(selector, 0);
    let mut depth = 0usize;
    std::iter::from_fn(move || {
        while let Some(index) = scanner.next_syntax_index() {
            match selector.as_bytes().get(index) {
                Some(b'(') => depth += 1,
                Some(b')') => depth = depth.saturating_sub(1),
                Some(b':' | b'>' | b'/' | b'*') if depth == 0 => {
                    return Some((index, selector.get(index..)?));
                }
                _ => {}
            }
        }
        None
    })
}

fn starts_deep(tail: &str) -> bool {
    legacy_deep::is_marker_at(tail, 0) || DEEP.iter().any(|marker| tail.starts_with(marker))
}

/// Return the function containing a deep boundary and the end of the
/// first top-level :is() or :where() that precedes it, if any.
fn deep_container(selector: &str) -> Option<(PseudoFunction, Option<usize>)> {
    let mut anchor = None;
    for (index, tail) in outer_markers(selector) {
        // In :deep(:is(...)) the entire argument is already unscoped.
        if starts_deep(tail) {
            return None;
        }
        if let Some(marker) = CONTAINERS.iter().find(|marker| tail.starts_with(**marker)) {
            let function = find_pseudo_function_from(selector, marker, index)?;
            if has_deep(function.parts(selector).1) {
                return Some((function, anchor));
            }
            if anchor.is_none() && matches!(*marker, ":is(" | ":where(") {
                anchor = Some(function.end);
            }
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
        if needs_space(left) {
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
    let output = unwrap_deep_selectors(&output);
    if may_have_deep(&output) && legacy_deep::contains_marker(&output) {
        // A suffix may begin with a combinator immediately after ')'. The
        // standalone legacy normalizer cannot see that preceding compound.
        if legacy_deep::is_marker_at(output.trim_ascii_start(), 0) && needs_space(target) {
            target.push(' ');
        }
        target.push_str(&legacy_deep::strip_legacy_markers(&output));
    } else {
        target.push_str(&output);
    }
}

fn needs_space(left: &str) -> bool {
    !left.is_empty() && !left.ends_with(['(', ',', ' ', '\n', '\t', '\r', '\x0c'])
}

fn outer_global(selector: &str) -> Option<&str> {
    for (index, tail) in outer_markers(selector) {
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
    None
}

fn slot_owns_scope(after: &str) -> bool {
    for (index, tail) in outer_markers(after) {
        if starts_deep(tail) {
            return false;
        }
        for marker in ["::v-slotted(", ":slotted("] {
            if tail.starts_with(marker) {
                return find_pseudo_function_from(after, marker, index).is_some();
            }
        }
    }
    false
}

// Keep Vue's per-branch specificity when the next function will not split.
// Only another unanchored mixed :has() with a tail can repeat this expansion.
fn splits_again(after: &str) -> bool {
    let Some((next, None)) = deep_container(after) else {
        return false;
    };
    let (before, inner, tail) = next.parts(after);
    !tail.is_empty()
        && after.get(next.start..next.inner_start) == Some(":has(")
        && only_pseudos_and_combinators(before)
        && split_selector_list(inner)
            .iter()
            .any(|branch| !has_deep(branch))
}

// Process nested selector lists with an explicit stack. This keeps the call
// stack bounded without returning unscoped CSS for deeply nested input.
enum Step<'a> {
    Scope(&'a str),
    Text(&'a str),
    Inherited(&'a str),
}

pub(super) fn scope_branch(selector: &str, id: &str) -> String {
    if !may_have_deep(selector) {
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
    if selector.contains("global(")
        && let Some(global) = outer_global(selector)
    {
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
    let mut branches = split_selector_list(inner);
    let has_compound = !only_pseudos_and_combinators(before);
    let anchored = has_compound || anchor.is_some();
    let mixed_tail =
        !anchored && !after.is_empty() && branches.iter().any(|branch| !has_deep(branch));
    if mixed_tail && marker == ":not(" {
        // Splitting a negation would turn an intersection into a union.
        output.push_str(&add_scope_to_selector_end(selector, id));
        return;
    }
    if mixed_tail && marker == ":has(" && after.contains(":has(") && splits_again(after) {
        group_local_has(&mut branches, scratch);
    }
    if anchored && after.contains("slotted(") && slot_owns_scope(after) {
        // The slot supplies the only attribute. The outer selector still
        // anchors the branches, so their deep descendants remain unscoped.
        output.push_str(before);
    } else if has_compound {
        let prefix = before.trim_ascii_end();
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
        // CSS whitespace is exactly ASCII whitespace. Other spaces such as
        // U+00A0 are valid identifier characters.
        let branch = branch.trim_ascii();
        if mixed_tail {
            // A local branch transfers scope to the tail. Keep the wrapper
            // around each branch to retain :where() specificity.
            if !has_deep(branch) {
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

// Only :has() can keep splitting the same tail: an earlier :is() or :where()
// establishes an anchor, and :not() cannot be distributed. Keep alternatives
// that share the next :has() in one relative selector list. Each step then
// schedules the remaining unscoped suffix once.
fn group_local_has<'a>(branches: &mut SmallVec<[&'a str; 4]>, scratch: &'a Allocator) {
    let mut local = String::default();
    let mut first = None;
    let mut kept = 0;
    branches.retain(|branch| {
        if has_deep(branch) {
            kept += 1;
            return true;
        }
        if first.is_none() {
            first = Some(kept);
        } else {
            local.push_str(", ");
        }
        local.push_str(branch.trim_ascii());
        false
    });
    if let Some(index) = first {
        branches.insert(index, scratch.alloc_str(&local));
    }
}
