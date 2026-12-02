use super::TailwindEnforceCanonicalClasses;
use crate::rules::ecosystem::tailwind::test_support::{Project, config, fixed, found};

const SPELLINGS: &[(&str, bool, &str)] = &[
    ("flex", true, "flex"),
    ("p-[16px]", true, "p-4"),
    ("!p-2", true, "p-2!"),
    ("hover:w-[100px]", true, "hover:w-25"),
    ("rounded-wer", false, "rounded-wer"),
];

fn lint(source: &str) -> crate::linter::LintResult {
    Project::canonical(SPELLINGS).lint(
        Box::new(TailwindEnforceCanonicalClasses::configured(config())),
        source,
    )
}

#[test]
fn each_class_tailwind_spells_differently_is_reported_and_fixed() {
    let source =
        r#"<div class="flex p-[16px] !p-2" :class="cn('hover:w-[100px]', 'rounded-wer')">x</div>"#;
    let result = lint(source);
    assert_eq!(
        found(source, &result),
        [
            (
                "p-[16px]",
                "`p-[16px]` is written `p-4` in Tailwind CSS".into()
            ),
            ("!p-2", "`!p-2` is written `p-2!` in Tailwind CSS".into()),
            (
                "hover:w-[100px]",
                "`hover:w-[100px]` is written `hover:w-25` in Tailwind CSS".into()
            ),
        ]
    );
    assert_eq!(
        fixed(source, &result),
        r#"<div class="flex p-4 p-2!" :class="cn('hover:w-25', 'rounded-wer')">x</div>"#
    );
}

#[test]
fn canonical_and_unknown_classes_are_left_alone() {
    let source = r#"<div class="flex rounded-wer">x</div>"#;
    assert_eq!(found(source, &lint(source)), []);
}
