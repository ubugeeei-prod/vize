use super::TailwindNoConflictingClasses;
use crate::rules::ecosystem::tailwind::test_support::{Project, Seed, config, found};

const PADDING: &str = "\u{2}&\u{1}padding";
const FACTS: &[Seed<'_>] = &[
    ("p-2", true, Some(PADDING)),
    ("p-4", true, Some(PADDING)),
    ("p-2!", true, Some(PADDING)),
    ("px-4", true, Some("\u{2}&\u{1}padding-inline")),
    (
        "hover:p-4",
        true,
        Some("\u{2}@media (hover: hover)\u{2}&:hover\u{1}padding"),
    ),
    (
        "text-sm",
        true,
        Some("\u{2}&\u{1}font-size\u{3}\u{2}&\u{1}line-height"),
    ),
    (
        "shadow",
        true,
        Some("\u{2}&\u{1}--tw-shadow\u{3}\u{2}&\u{1}box-shadow"),
    ),
    (
        "shadow-lg",
        true,
        Some("\u{2}&\u{1}--tw-shadow\u{3}\u{2}&\u{1}box-shadow"),
    ),
    ("rounded-wer", false, None),
];

fn lint(source: &str) -> Vec<(&str, std::string::String)> {
    let project = Project::new(FACTS, None);
    let result = project.lint(
        Box::new(TailwindNoConflictingClasses::configured(config())),
        source,
    );
    found(source, &result)
}

#[test]
fn a_later_class_that_sets_the_same_properties_is_reported() {
    let source = r#"<div class="p-2 text-sm p-4 shadow shadow-lg">x</div>"#;
    assert_eq!(
        lint(source),
        [
            ("p-4", "`p-4` overrides `p-2`: both set `padding`".into()),
            (
                "shadow-lg",
                "`shadow-lg` overrides `shadow`: both set `box-shadow`".into()
            ),
        ]
    );
}

#[test]
fn other_variants_properties_and_lists_do_not_conflict() {
    for source in [
        r#"<div class="p-2 hover:p-4 px-4 rounded-wer">x</div>"#,
        r#"<div class="p-2" :class="big ? 'p-4' : ''">x</div>"#,
        r#"<div :class="cn('p-2', big && 'p-4')">x</div>"#,
        r#"<div class="p-2 p-2">x</div>"#,
    ] {
        assert_eq!(lint(source), [], "{source}");
    }
}

#[test]
fn helper_and_binding_lists_are_checked_like_static_ones() {
    let source = r#"<div :class="['p-2 p-2! text-sm', cn('shadow shadow-lg')]">x</div>"#;
    assert_eq!(
        lint(source),
        [
            ("p-2!", "`p-2!` overrides `p-2`: both set `padding`".into()),
            (
                "shadow-lg",
                "`shadow-lg` overrides `shadow`: both set `box-shadow`".into()
            ),
        ]
    );
}

#[test]
fn standalone_helpers_use_the_modules_entry_and_authored_ranges() {
    use super::super::class_lists::Callees;
    use crate::Linter;
    use crate::rule::RuleRegistry;

    let project = Project::new(FACTS, None);
    let mut settings = config();
    settings.callees = Callees::new(Some(vec!["styles".into()]));
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(TailwindNoConflictingClasses::configured(settings)));
    let linter = Linter::with_registry(registry);
    let source = r#"const label = "é p-2 p-4";
cn("p-2 p-4");
styles(big ? "p-2" : "p-4");
styles("p-2 hover:p-4");
export const badge = styles("p-2 p-4");"#;
    for extension in ["js", "ts", "tsx"] {
        let path = project
            .component
            .replace("Card.vue", &format!("badge.{extension}"));
        let result = linter.lint_script(source, &path);
        assert_eq!(
            found(source, &result),
            [("p-4", "`p-4` overrides `p-2`: both set `padding`".into())]
        );
        assert_eq!(
            result.diagnostics[0].start as usize,
            source.rfind("p-4").unwrap()
        );
    }
}
