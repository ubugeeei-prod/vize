use super::TailwindNoDuplicateClasses;
use crate::linter::{LintResult, Linter};
use crate::rule::RuleRegistry;

fn lint(source: &str) -> LintResult {
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(TailwindNoDuplicateClasses::default()));
    Linter::with_registry(registry).lint_template(source, "test.vue")
}

/// The reported class texts and the source after applying every fix.
fn check(source: &str) -> (Vec<&str>, std::string::String) {
    let result = lint(source);
    let reported = result
        .diagnostics
        .iter()
        .map(|diagnostic| &source[diagnostic.start as usize..diagnostic.end as usize])
        .collect();
    let mut edits = result
        .diagnostics
        .iter()
        .flat_map(|diagnostic| diagnostic.fix.as_ref().expect("fix").edits.iter())
        .collect::<Vec<_>>();
    edits.sort_by_key(|edit| std::cmp::Reverse(edit.start));
    let mut fixed: std::string::String = source.into();
    for edit in edits {
        fixed.replace_range(edit.start as usize..edit.end as usize, &edit.new_text);
    }
    (reported, fixed)
}

#[test]
fn distinct_classes_and_classes_in_separate_lists_are_valid() {
    for source in [
        r#"<div class="flex p-2">x</div>"#,
        r#"<div class="p-2" :class="['p-2', { 'p-2': on }]">x</div>"#,
        r#"<div :class="`text-${size} text-red-500`">x</div>"#,
        r#"<div :class="`p-2 ${a}p-2`">x</div>"#,
        r#"<div :title="'a a'">x</div>"#,
    ] {
        assert_eq!(check(source).0, Vec::<&str>::new(), "{source}");
    }
}

#[test]
fn a_repeated_class_is_reported_on_itself_and_removed() {
    let (reported, fixed) = check(r#"<div class="flex p-2 flex hover:p-2 p-2">x</div>"#);
    assert_eq!(reported, ["flex", "p-2"]);
    assert_eq!(fixed, r#"<div class="flex p-2 hover:p-2">x</div>"#);
}

#[test]
fn object_keys_keep_diagnostics_without_colliding_normalization_fixes() {
    for source in [
        r#"<div :class="{ 'flex flex': on, flex: false }" />"#,
        r#"<div :class="{ ...{ 'flex flex': on, flex: false } }" />"#,
        r#"<div :class="{ 'flex flex': on, ['flex']: false }" />"#,
        r#"<div :class="{ 'flex flex': on, [dynamic]: false }" />"#,
        r#"<div :class="{ 'flex flex': on, ...other }" />"#,
        r#"<div :class="{ 'flex flex': on, ' flex ': false }" />"#,
        r#"<div :class="{ '__proto__ __proto__': on }" />"#,
    ] {
        let result = lint(source);
        let (key, length, message) = if source.contains("__proto__") {
            ("__proto__ __proto__", 9, "Duplicate class `__proto__`")
        } else {
            ("flex flex", 4, "Duplicate class `flex`")
        };
        let start = source.find(key).expect("authored key") as u32 + length + 1;
        let actual = result
            .diagnostics
            .iter()
            .map(|d| (d.start, d.end, d.message.as_str(), d.fix.is_some()))
            .collect::<Vec<_>>();
        assert_eq!(
            actual,
            [(start, start + length, message, false)],
            "{source}"
        );
    }
    let source = r#"<div :class="{ ...['flex flex'], ...'flex flex' }" />"#;
    assert_eq!(check(source), (vec![], source.into()));
}

#[test]
fn noncolliding_object_keys_keep_their_duplicate_fixes() {
    let source = r#"<div :class="{ 'flex flex': on, hidden: false }" />"#;
    assert_eq!(
        check(source),
        (
            vec!["flex"],
            r#"<div :class="{ 'flex': on, hidden: false }" />"#.into()
        )
    );
}

#[test]
fn class_bindings_and_helper_calls_are_checked() {
    let source =
        r#"<div :class="[{ 'a b a': on }, on ? 'c c' : 'd', cn('e  f e', g && 'h h')]">x</div>"#;
    let (reported, fixed) = check(source);
    assert_eq!(reported, ["a", "c", "e", "h"]);
    assert_eq!(
        fixed,
        r#"<div :class="[{ 'a b': on }, on ? 'c' : 'd', cn('e  f', g && 'h')]">x</div>"#
    );
}

#[test]
fn template_quasis_compare_whole_classes_only() {
    let (reported, fixed) = check(r#"<div :class="`a a${b} c c`">x</div>"#);
    assert_eq!(reported, ["c"]);
    assert_eq!(fixed, r#"<div :class="`a a${b} c`">x</div>"#);
}
