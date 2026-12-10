use super::*;

#[test]
fn the_shared_guard_text_has_one_rewrite_target() {
    assert_eq!(COMPONENT_PROP_HELPERS.matches(ABSENT_KEYS).count(), 1);
    for text in [
        crate::virtual_ts::helpers::VUE_TYPE_HELPERS,
        crate::virtual_ts::helpers::LEGACY_CONTENT_MAPPER_TYPE_HELPERS,
    ] {
        assert_eq!(text.matches(ABSENT_KEYS).count(), 1);
        let exact = helpers(text, true);
        assert_eq!(exact.matches(EXACT_ABSENT_KEYS).count(), 1);
        assert_eq!(exact.matches(ABSENT_KEYS).count(), 0);
    }
    assert_eq!(
        crate::virtual_ts::helpers::CONTENT_MAPPER_TYPE_HELPERS
            .matches(IMPORTED_ALIASES)
            .count(),
        1
    );
}

#[test]
fn local_declarations_replace_the_imported_guard_and_its_user() {
    let local = local_declarations();
    assert_eq!(local.lines().count(), 2);
    assert_eq!(local.matches(GUARD_DECLARATION).count(), 1);
    assert_eq!(local.matches(INSTANCE_DECLARATION).count(), 1);
    assert_eq!(local.matches(EXACT_ABSENT_KEYS).count(), 1);
    let exact = helpers(
        crate::virtual_ts::helpers::CONTENT_MAPPER_TYPE_HELPERS,
        true,
    );
    assert_eq!(exact.matches(IMPORTED_ALIASES).count(), 0);
    assert_eq!(exact.matches(local.as_str()).count(), 1);
}

#[test]
fn disabled_helpers_stay_borrowed() {
    let text = crate::virtual_ts::helpers::VUE_TYPE_HELPERS;
    assert!(matches!(helpers(text, false), Cow::Borrowed(_)));
}

#[test]
fn literal_props_name_their_required_keys() {
    assert_eq!(
        literal_required_keys("{ fooBar: number; label?: string; 'x-y': 1; run(): void }"),
        Some(vec![
            String::from("fooBar"),
            String::from("x-y"),
            String::from("run")
        ])
    );
    assert_eq!(
        literal_required_keys("<({ kind: 'a'; a: number } | { kind: 'b' }) & { id: string }>"),
        Some(vec![
            String::from("kind"),
            String::from("a"),
            String::from("kind"),
            String::from("id")
        ])
    );
    assert_eq!(literal_required_keys("Props"), None);
    assert_eq!(literal_required_keys("{ [key: string]: number }"), None);
    assert_eq!(literal_required_keys("{ [key]: number }"), None);
}

#[test]
fn only_a_changed_lowercase_spelling_is_kebab_distinct() {
    assert!(kebab_distinct("fooBar"));
    assert!(kebab_distinct("modelValue"));
    assert!(!kebab_distinct("count"));
    assert!(!kebab_distinct("r0"));
    assert!(!kebab_distinct("foo-bar"));
}
