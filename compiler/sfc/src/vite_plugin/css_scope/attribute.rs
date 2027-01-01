use super::{
    find_last_compound_start, find_matching_paren, find_pseudo_function_from,
    find_scope_insert_position, functional::outer_markers, push_scope_attr, split_selector_list,
};
use crate::css::scoped_selector::split_before_trailing_universal_or_pseudo;
use vize_carton::String;

pub(super) fn add_scope_to_selector_end(selector: &str, scope_id: &str) -> String {
    if let Some(scoped) = scope_anchor(selector, scope_id, true) {
        return scoped;
    }
    if let Some((prefix, boundary, suffix)) = split_before_trailing_universal_or_pseudo(selector) {
        let mut output = add_scope_to_selector_end(prefix.trim_ascii_end(), scope_id);
        output.push_str(boundary);
        output.push_str(suffix.trim_ascii_start());
        return output;
    }

    let (before_target, target) = selector
        .split_at_checked(find_last_compound_start(selector))
        .unwrap_or(("", selector));
    let (head, tail) = target
        .split_at_checked(find_scope_insert_position(target))
        .unwrap_or((target, ""));

    let mut output = String::with_capacity(selector.len() + scope_id.len() + 2);
    output.push_str(before_target);
    output.push_str(head);
    push_scope_attr(&mut output, scope_id);
    output.push_str(tail);
    output
}

/// A slot supplies its own attribute. Only a functional anchor still needs
/// recursive scoping in the prefix before :slotted().
pub(super) fn scope_functional_anchor(selector: &str, scope_id: &str) -> Option<String> {
    scope_anchor(selector, scope_id, false)
}

/// Without a class, type or attribute, Vue uses the first outer :is/:where
/// or non-leading universal. A list nested inside :has() cannot own this scope.
fn scope_anchor(selector: &str, scope_id: &str, scope_universal: bool) -> Option<String> {
    if !selector.contains(['(', '*']) {
        return None;
    }
    let (start, marker) = outer_markers(selector).find_map(|(index, tail)| {
        if index > 0 && tail.starts_with('*') && !tail.starts_with("*|") {
            return Some((index, "*"));
        }
        [":is(", ":where("]
            .into_iter()
            .find(|marker| tail.starts_with(marker))
            .map(|marker| (index, marker))
    })?;
    if !only_pseudos_and_combinators(selector.get(..start)?) {
        return None;
    }
    if marker == "*" {
        let (head, tail) = selector.split_at_checked(start + 1)?;
        if !scope_universal || !only_pseudos_and_combinators(tail) {
            return None;
        }
        let mut output = String::from(head);
        push_scope_attr(&mut output, scope_id);
        output.push_str(tail);
        return Some(output);
    }
    let function = find_pseudo_function_from(selector, marker, start)?;
    let (_, inner, after) = function.parts(selector);
    if !only_pseudos_and_combinators(after) {
        return None;
    }
    let mut output = String::with_capacity(selector.len() + scope_id.len() + 2);
    output.push_str(selector.get(..function.inner_start)?);
    for (index, branch) in split_selector_list(inner).iter().enumerate() {
        if index > 0 {
            output.push(',');
        }
        output.push_str(add_scope_to_selector_end(branch.trim_ascii(), scope_id).as_str());
    }
    output.push_str(selector.get(function.inner_end..)?);
    Some(output)
}

pub(super) fn only_pseudos_and_combinators(mut tail: &str) -> bool {
    while !tail.is_empty() {
        tail = tail.trim_start_matches([' ', '\t', '\n', '\r', '\u{c}', '>', '+', '~', '|', '*']);
        if tail.is_empty() {
            return true;
        }
        if let Some(comment) = tail.strip_prefix("/*") {
            let Some(end) = comment.find("*/") else {
                return false;
            };
            let Some(rest) = comment.get(end + 2..) else {
                return false;
            };
            tail = rest;
            continue;
        }
        let Some(pseudo) = tail.strip_prefix(':') else {
            return false;
        };
        let end = pseudo
            .find(|c: char| !(c.is_alphanumeric() || matches!(c, '-' | '_' | ':')))
            .unwrap_or(pseudo.len());
        let Some(rest) = pseudo.get(end..) else {
            return false;
        };
        tail = rest;
        if tail.starts_with('(') {
            let Some(end) = find_matching_paren(tail, 0) else {
                return false;
            };
            let Some(rest) = tail.get(end + 1..) else {
                return false;
            };
            tail = rest;
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::super::scope_css_for_pipeline;

    #[test]
    fn original_mixed_and_functional_rules_have_complete_pipeline_output() {
        for (source, expected) in [
            (
                include_str!(
                    "../../../../../tests/_fixtures/differential/compiler/scoped-slotted-where-7942/mixed.css"
                ),
                include_str!(
                    "../../../../../tests/_fixtures/differential/compiler/scoped-slotted-where-7942/mixed.pipeline.css"
                ),
            ),
            (
                include_str!(
                    "../../../../../tests/_fixtures/differential/compiler/scoped-slotted-where-7942/functional.css"
                ),
                include_str!(
                    "../../../../../tests/_fixtures/differential/compiler/scoped-slotted-where-7942/functional.pipeline.css"
                ),
            ),
            (
                include_str!(
                    "../../../../../tests/_fixtures/differential/compiler/scoped-slotted-where-7942/is-list.css"
                ),
                include_str!(
                    "../../../../../tests/_fixtures/differential/compiler/scoped-slotted-where-7942/is-list.pipeline.css"
                ),
            ),
            (
                include_str!(
                    "../../../../../tests/_fixtures/differential/compiler/scoped-slotted-where-7942/later-anchor.css"
                ),
                include_str!(
                    "../../../../../tests/_fixtures/differential/compiler/scoped-slotted-where-7942/later-anchor.pipeline.css"
                ),
            ),
            (
                include_str!(
                    "../../../../../tests/_fixtures/differential/compiler/scoped-slotted-where-7942/class-anchor.css"
                ),
                include_str!(
                    "../../../../../tests/_fixtures/differential/compiler/scoped-slotted-where-7942/class-anchor.pipeline.css"
                ),
            ),
        ] {
            assert_eq!(
                scope_css_for_pipeline(source, "data-v-1").as_str(),
                expected
            );
        }
    }
}
