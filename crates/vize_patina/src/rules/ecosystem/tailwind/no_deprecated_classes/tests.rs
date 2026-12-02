use super::TailwindNoDeprecatedClasses;
use crate::rules::ecosystem::tailwind::test_support::{Project, config, fixed, found};

const SPELLINGS: &[(&str, bool, &str)] = &[
    ("flex", true, "flex"),
    ("flex-grow", true, "grow"),
    ("hover:overflow-ellipsis", true, "hover:text-ellipsis"),
    ("p-[16px]", true, "p-4"),
    ("!p-2", true, "p-2!"),
    ("bg-opacity-50", false, "bg-opacity-50"),
    ("md:flex-shrink-0!", false, "md:flex-shrink-0!"),
    ("decoration-clone", false, "decoration-clone"),
    ("rounded-wer", false, "rounded-wer"),
    ("flex-grow-typo", false, "flex-grow-typo"),
    ("decoration-clone-typo", false, "decoration-clone-typo"),
    ("-flex-grow", false, "-flex-grow"),
];

fn lint(source: &str) -> crate::linter::LintResult {
    Project::canonical(SPELLINGS).lint(
        Box::new(TailwindNoDeprecatedClasses::configured(config())),
        source,
    )
}

#[test]
fn legacy_names_are_replaced_by_the_name_tailwind_gives() {
    let source = r#"<div class="flex flex-grow hover:overflow-ellipsis">x</div>"#;
    let result = lint(source);
    assert_eq!(
        found(source, &result),
        [
            ("flex-grow", "`flex-grow` is a legacy Tailwind CSS class; use `grow`".into()),
            (
                "hover:overflow-ellipsis",
                "`hover:overflow-ellipsis` is a legacy Tailwind CSS class; use `hover:text-ellipsis`"
                    .into()
            ),
        ]
    );
    assert_eq!(
        fixed(source, &result),
        r#"<div class="flex grow hover:text-ellipsis">x</div>"#
    );
}

#[test]
fn removed_v3_names_use_the_upgrade_guide() {
    let source =
        r#"<div class="bg-opacity-50 md:flex-shrink-0! decoration-clone rounded-wer">x</div>"#;
    let result = lint(source);
    assert_eq!(
        found(source, &result),
        [
            (
                "bg-opacity-50",
                "`bg-opacity-50` was removed in Tailwind CSS v4; add an opacity modifier to the color class instead, such as `bg-black/50`".into()
            ),
            (
                "md:flex-shrink-0!",
                "`md:flex-shrink-0!` is a legacy Tailwind CSS class; use `md:shrink-0!`".into()
            ),
            (
                "decoration-clone",
                "`decoration-clone` is a legacy Tailwind CSS class; use `box-decoration-clone`".into()
            ),
        ]
    );
    let fixable = result
        .diagnostics
        .iter()
        .map(|diagnostic| diagnostic.fix.is_some())
        .collect::<Vec<_>>();
    assert_eq!(fixable, [false, true, true]);
}

#[test]
fn arbitrary_values_and_importance_are_canonical_not_deprecated() {
    let source = r#"<div class="p-[16px] !p-2">x</div>"#;
    assert_eq!(found(source, &lint(source)), []);
}

#[test]
fn unknown_lookalikes_are_not_given_an_unknown_replacement() {
    let source = r#"<div class="flex-grow-typo decoration-clone-typo -flex-grow">x</div>"#;
    assert_eq!(found(source, &lint(source)), []);
}
