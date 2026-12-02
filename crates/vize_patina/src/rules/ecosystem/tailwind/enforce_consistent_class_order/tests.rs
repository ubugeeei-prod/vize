use super::TailwindEnforceConsistentClassOrder;
use crate::rules::ecosystem::tailwind::test_support::{Project, config, fixed, found};

const ORDER: &[(&str, &[&str])] = &[
    ("text-sm p-4 flex", &["flex", "p-4", "text-sm"]),
    ("flex p-4 text-sm", &["flex", "p-4", "text-sm"]),
    (
        "hover:p-2 rounded-wer p-2",
        &["rounded-wer", "p-2", "hover:p-2"],
    ),
    ("b a", &["a", "b"]),
];

fn lint(source: &str) -> crate::linter::LintResult {
    Project::sorted(ORDER).lint(
        Box::new(TailwindEnforceConsistentClassOrder::configured(config())),
        source,
    )
}

#[test]
fn an_unsorted_list_is_reported_and_sorted_keeping_its_whitespace() {
    let source =
        "<div class=\"text-sm  p-4\n  flex\" :class=\"cn('hover:p-2 rounded-wer p-2')\">x</div>";
    let result = lint(source);
    assert_eq!(
        found(source, &result),
        [
            (
                "text-sm  p-4\n  flex",
                "Tailwind CSS classes are not in Tailwind's order".into()
            ),
            (
                "hover:p-2 rounded-wer p-2",
                "Tailwind CSS classes are not in Tailwind's order".into()
            ),
        ]
    );
    assert_eq!(
        fixed(source, &result),
        "<div class=\"flex  p-4\n  text-sm\" :class=\"cn('rounded-wer p-2 hover:p-2')\">x</div>"
    );
}

#[test]
fn sorted_lists_and_glued_classes_stay() {
    for source in [
        r#"<div class="flex p-4 text-sm">x</div>"#,
        r#"<div class="p-4">x</div>"#,
        r#"<div :class="`b a${x}`">x</div>"#,
    ] {
        assert_eq!(found(source, &lint(source)), [], "{source}");
    }
}
