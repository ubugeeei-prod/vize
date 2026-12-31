use super::{
    PseudoFunction, attribute::scope_functional_anchor, find_scope_insert_position,
    trailing_combinator_start,
};
use vize_carton::String;

pub(super) fn scope_slotted_selector(
    body: &str,
    slotted: &PseudoFunction,
    scope_id: &str,
) -> String {
    let (before, inner, after) = slotted.parts(body);
    let before = before.trim_ascii_end();
    let mut scoped = String::with_capacity(body.len() + scope_id.len() * 2 + 4);

    if !before.is_empty() {
        let scoped_before =
            scope_functional_anchor(before, scope_id).unwrap_or_else(|| String::from(before));
        scoped.push_str(scoped_before.as_str());
        if !selector_ends_with_combinator(before) {
            scoped.push(' ');
        }
    }

    push_slotted_target(&mut scoped, inner, scope_id);
    scoped.push_str(after);
    scoped
}

fn selector_ends_with_combinator(selector: &str) -> bool {
    trailing_combinator_start(selector.trim_ascii_end()).is_some()
}

pub(super) fn push_slotted_target(output: &mut String, inner: &str, scope_id: &str) {
    let target = strip_slotted_leading_universal(inner.trim_ascii());
    if target.starts_with(":where(") || target.starts_with(":is(") {
        let mut slotted_id = String::from(scope_id);
        slotted_id.push_str("-s");
        if let Some(scoped) = scope_functional_anchor(target, slotted_id.as_str()) {
            output.push_str(scoped.as_str());
            return;
        }
    }
    let (head, tail) = target
        .split_at_checked(find_scope_insert_position(target))
        .unwrap_or((target, ""));
    output.push_str(head);
    push_slotted_scope_attr(output, scope_id);
    output.push_str(tail);
}

fn strip_slotted_leading_universal(selector: &str) -> &str {
    slotted_leading_universal_end(selector)
        .and_then(|end| selector.get(end..))
        .unwrap_or(selector)
}

fn slotted_leading_universal_end(selector: &str) -> Option<usize> {
    let bytes = selector.as_bytes();
    if bytes.first() == Some(&b'*') {
        if bytes.get(1) == Some(&b'|') && bytes.get(2) == Some(&b'*') {
            return Some(3);
        }
        return Some(1);
    }

    if bytes.first() == Some(&b'|') && bytes.get(1) == Some(&b'*') {
        return Some(2);
    }

    None
}

fn push_slotted_scope_attr(output: &mut String, scope_id: &str) {
    output.push('[');
    output.push_str(scope_id);
    output.push_str("-s]");
}

#[cfg(test)]
mod tests {
    use super::super::scope_css_for_pipeline;

    #[test]
    fn scopes_slotted_selectors_with_slotted_scope_id() {
        assert_eq!(
            scope_css_for_pipeline(":slotted(.foo) { color: red; }", "data-v-x").as_str(),
            ".foo[data-v-x-s]{color: red;}"
        );
        assert_eq!(
            scope_css_for_pipeline("::v-slotted(.foo) { color: red; }", "data-v-x").as_str(),
            ".foo[data-v-x-s]{color: red;}"
        );
        assert_eq!(
            scope_css_for_pipeline(":slotted(.foo):hover { color: red; }", "data-v-x").as_str(),
            ".foo[data-v-x-s]:hover{color: red;}"
        );
    }

    #[test]
    fn scopes_nested_slotted_selector_with_slotted_scope_id() {
        assert_eq!(
            scope_css_for_pipeline(".host { :slotted(.foo) { color: red; } }", "data-v-x").as_str(),
            " .host .foo[data-v-x-s]{color: red;}"
        );
    }

    #[test]
    fn scopes_nested_slotted_selectors_after_parent_combinators() {
        assert_eq!(
            scope_css_for_pipeline(
                ".card { & > :slotted(*) { flex: 1; } & > :slotted(.title), & > :slotted(.subtitle) { line-height: 1.2; } & > :slotted(*):not(:last-child) { margin-bottom: 2px; } }",
                "data-v-x"
            )
            .as_str(),
            " .card >[data-v-x-s]{flex: 1;} .card >.title[data-v-x-s],.card >.subtitle[data-v-x-s]{line-height: 1.2;} .card >[data-v-x-s]:not(:last-child){margin-bottom: 2px;}"
        );
        assert_eq!(
            scope_css_for_pipeline(
                ".card { & || :slotted(*) { display: table-cell; } }",
                "data-v-x"
            )
            .as_str(),
            " .card ||[data-v-x-s]{display: table-cell;}"
        );
    }
}
