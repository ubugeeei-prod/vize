//! A deep boundary belongs to its selector branch. Looking for the first
//! marker in the whole rule would consume a prefix with an unclosed function.
use super::{
    PseudoFunction, Scanner, add_scope_before_trailing_combinator, add_scope_to_selector_end,
    attribute::only_pseudos_and_combinators, find_pseudo_function_any, find_pseudo_function_from,
    push_scope_attr, scope_selector_list, scope_simple_selector, split_selector_list,
    unwrap_deep_selectors,
};
use vize_carton::String;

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
fn inherited(mut selector: &str) -> String {
    let mut output = String::default();
    while let Some(deep) = find_pseudo_function_any(selector, DEEP) {
        let (before, inner, after) = deep.parts(selector);
        output.push_str(before);
        if !output.is_empty() && !output.ends_with(['(', ',', ' ', '\n', '\t', '\r']) {
            output.push(' ');
        }
        output.push_str(inner);
        selector = after;
    }
    output.push_str(selector);
    unwrap_deep_selectors(&output)
}

pub(super) fn scope_branch(selector: &str, id: &str, depth: usize) -> String {
    if !selector.contains("deep(") {
        return scope_simple_selector(selector, id);
    }
    // Bound recursion on untrusted, deeply nested pseudo functions.
    if depth >= 64 {
        return String::from(selector);
    }
    let Some((function, anchor)) = deep_container(selector) else {
        return scope_simple_selector(selector, id);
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
        return add_scope_to_selector_end(selector, id);
    }
    let mut output = String::with_capacity(selector.len() + id.len() + 2);
    if has_compound {
        let prefix = before.trim_end();
        output.push_str(&add_scope_before_trailing_combinator(prefix, id));
        output.push_str(before.get(prefix.len()..).unwrap_or_default());
    } else if let Some((head, tail)) = anchor.and_then(|end| before.split_at_checked(end)) {
        // The earlier function itself owns this scope. Moving the attribute
        // inside :where() would drop its specificity.
        output.push_str(head);
        push_scope_attr(&mut output, id);
        output.push_str(tail);
    } else if !mixed_tail {
        output.push_str(before);
    }
    if !mixed_tail {
        output.push_str(marker);
    }
    for (i, branch) in branches.iter().enumerate() {
        if i != 0 {
            output.push_str(", ");
        }
        let branch = branch.trim();
        if mixed_tail {
            // Only the local branches can transfer their scope to a later
            // compound. Keep the function wrapper (especially :where).
            let single = vize_carton::cstr!("{before}{marker}{branch}){after}");
            if find_pseudo_function_any(branch, DEEP).is_none() {
                output.push_str(&add_scope_to_selector_end(&single, id));
            } else {
                output.push_str(&scope_branch(&single, id, depth + 1));
            }
        } else if anchored {
            output.push_str(&inherited(branch));
        } else {
            output.push_str(&scope_branch(branch, id, depth + 1));
        }
    }
    if !mixed_tail {
        output.push(')');
        output.push_str(&inherited(after));
    }
    output
}
