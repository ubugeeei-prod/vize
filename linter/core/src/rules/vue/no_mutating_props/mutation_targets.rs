//! Text-level matching of a mutation target against the component's props.
//!
//! Callers pass the *source slice of an assignment target* (`props.msg`,
//! `user.name`, `count`), never a whole expression, so matching a prefix here
//! cannot pick up an unrelated occurrence elsewhere in the expression.

use vize_shared_lib::FxHashSet;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum MutationTargetKind {
    Direct,
    Deep,
}

#[cfg(test)]
pub(super) fn is_prop_mutation_target(
    content: &str,
    prop_names: &FxHashSet<&str>,
    props_object: Option<&str>,
) -> bool {
    prop_mutation_target_kind(content, prop_names, props_object).is_some()
}

/// `props_object` is the local the component's `defineProps` initializes,
/// under the name its author gave it.
pub(super) fn prop_mutation_target_kind(
    content: &str,
    prop_names: &FxHashSet<&str>,
    props_object: Option<&str>,
) -> Option<MutationTargetKind> {
    let content = content.trim();
    if prop_names.contains(content) {
        return Some(MutationTargetKind::Direct);
    }

    if let Some(kind) = props_object
        .and_then(|local| content.strip_prefix(local))
        .and_then(|rest| props_object_member_mutation_kind(rest, prop_names))
    {
        return Some(kind);
    }

    prop_names.iter().find_map(|name| {
        content
            .strip_prefix(*name)
            .and_then(|rest| is_member_access_suffix(rest).then_some(MutationTargetKind::Deep))
    })
}

fn is_member_access_suffix(rest: &str) -> bool {
    rest.starts_with('.') || rest.starts_with('[') || rest.starts_with("?.")
}

fn props_object_member_mutation_kind(
    rest: &str,
    prop_names: &FxHashSet<&str>,
) -> Option<MutationTargetKind> {
    if let Some((name, suffix)) = props_member_root(rest) {
        if prop_names.is_empty() || prop_names.contains(name) {
            return Some(member_suffix_kind(suffix));
        }
        return None;
    }

    dynamic_props_member_access_kind(rest)
}

fn dynamic_props_member_access_kind(rest: &str) -> Option<MutationTargetKind> {
    let mut rest = rest.trim_start();
    if let Some(after_optional) = rest.strip_prefix("?.") {
        rest = after_optional.trim_start();
    }

    let after_bracket = rest.strip_prefix('[')?;
    let after_bracket = after_bracket.trim_start();
    if after_bracket.starts_with('\'') || after_bracket.starts_with('"') {
        return None;
    }
    let (_, suffix) = after_bracket.split_once(']')?;
    Some(member_suffix_kind(suffix))
}

fn props_member_root(rest: &str) -> Option<(&str, &str)> {
    let mut rest = rest.trim_start();
    let mut consumed_optional = false;
    if let Some(after_optional) = rest.strip_prefix("?.") {
        rest = after_optional.trim_start();
        consumed_optional = true;
    }

    if let Some(after_dot) = rest.strip_prefix('.') {
        return identifier_root(after_dot);
    }

    if consumed_optional && let Some(root) = identifier_root(rest) {
        return Some(root);
    }

    let after_bracket = rest.strip_prefix('[')?.trim_start();
    let quote = after_bracket.chars().next()?;
    if quote != '\'' && quote != '"' {
        return None;
    }
    let (name, after_quote) = after_bracket.get(quote.len_utf8()..)?.split_once(quote)?;
    let after_close = after_quote.strip_prefix(']')?;
    (!name.is_empty()).then_some((name, after_close))
}

fn identifier_root(source: &str) -> Option<(&str, &str)> {
    let end = source
        .find(|ch: char| !(ch == '_' || ch == '$' || ch.is_ascii_alphanumeric()))
        .unwrap_or(source.len());
    (end > 0).then(|| source.split_at_checked(end)).flatten()
}

fn member_suffix_kind(suffix: &str) -> MutationTargetKind {
    if is_member_access_suffix(suffix.trim_start()) {
        MutationTargetKind::Deep
    } else {
        MutationTargetKind::Direct
    }
}

#[cfg(test)]
mod tests {
    use super::{MutationTargetKind, is_prop_mutation_target, prop_mutation_target_kind};
    use vize_shared_lib::FxHashSet;

    #[test]
    fn prop_mutation_target_matches_member_roots() {
        let prop_names = FxHashSet::from_iter(["count", "user"]);

        assert!(is_prop_mutation_target("count", &prop_names, None));
        assert!(is_prop_mutation_target("user.name", &prop_names, None));
        assert!(is_prop_mutation_target("user?.name", &prop_names, None));
        assert!(is_prop_mutation_target(
            "props.count",
            &prop_names,
            Some("props")
        ));
        assert!(is_prop_mutation_target(
            "props.user.name",
            &prop_names,
            Some("props")
        ));
        assert!(is_prop_mutation_target(
            "props['count']",
            &prop_names,
            Some("props")
        ));
        assert!(is_prop_mutation_target(
            "props[key]",
            &prop_names,
            Some("props")
        ));
        assert!(is_prop_mutation_target(
            "props[key].name",
            &prop_names,
            Some("props")
        ));
        assert!(is_prop_mutation_target(
            "props?.user.name",
            &prop_names,
            Some("props")
        ));
        assert!(!is_prop_mutation_target(
            "props.extra",
            &prop_names,
            Some("props")
        ));
        assert!(!is_prop_mutation_target(
            "props['extra']",
            &prop_names,
            Some("props")
        ));
        assert!(!is_prop_mutation_target(
            "props.user.name",
            &prop_names,
            None
        ));
        assert!(!is_prop_mutation_target("counter.value", &prop_names, None));
        assert!(!is_prop_mutation_target(
            "propsState.count",
            &prop_names,
            Some("props")
        ));

        // The local keeps the name its author chose; a longer identifier that
        // merely starts with it is another binding.
        assert!(is_prop_mutation_target("p.count", &prop_names, Some("p")));
        assert!(is_prop_mutation_target(
            "p?.user.name",
            &prop_names,
            Some("p")
        ));
        assert!(!is_prop_mutation_target(
            "pending.count",
            &prop_names,
            Some("p")
        ));
        assert!(!is_prop_mutation_target(
            "props.count",
            &prop_names,
            Some("p")
        ));

        let unknown_prop_names = FxHashSet::default();
        assert!(is_prop_mutation_target(
            "props.title",
            &unknown_prop_names,
            Some("props")
        ));
        assert!(is_prop_mutation_target(
            "props[field]",
            &unknown_prop_names,
            Some("props")
        ));
    }

    #[test]
    fn prop_mutation_target_kind_distinguishes_direct_and_deep() {
        let prop_names = FxHashSet::from_iter(["count", "user"]);

        assert_eq!(
            prop_mutation_target_kind("count", &prop_names, None),
            Some(MutationTargetKind::Direct)
        );
        assert_eq!(
            prop_mutation_target_kind("user.name", &prop_names, None),
            Some(MutationTargetKind::Deep)
        );
        assert_eq!(
            prop_mutation_target_kind("props.count", &prop_names, Some("props")),
            Some(MutationTargetKind::Direct)
        );
        assert_eq!(
            prop_mutation_target_kind("props.user.name", &prop_names, Some("props")),
            Some(MutationTargetKind::Deep)
        );
        assert_eq!(
            prop_mutation_target_kind("props['count']", &prop_names, Some("props")),
            Some(MutationTargetKind::Direct)
        );
        assert_eq!(
            prop_mutation_target_kind("props['user'].name", &prop_names, Some("props")),
            Some(MutationTargetKind::Deep)
        );
        assert_eq!(
            prop_mutation_target_kind("props[key]", &prop_names, Some("props")),
            Some(MutationTargetKind::Direct)
        );
        assert_eq!(
            prop_mutation_target_kind("props[key].name", &prop_names, Some("props")),
            Some(MutationTargetKind::Deep)
        );
    }
}
