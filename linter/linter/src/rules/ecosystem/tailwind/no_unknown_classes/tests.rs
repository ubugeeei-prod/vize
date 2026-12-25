use super::TailwindNoUnknownClasses;
use crate::rules::ecosystem::tailwind::test_support::{Project, Seed, config, config_with, found};
use vize_shared_lib::config::TailwindEntry;

const FACTS: &[Seed<'_>] = &[
    ("flex", true, Some("\u{2}&\u{1}display")),
    ("rounded-lg", true, Some("\u{2}&\u{1}border-radius")),
    ("rounded-wer", false, None),
    ("btn", false, None),
    ("icon-home", false, None),
    ("group", false, None),
    ("peer/field", false, None),
    ("tab-4", true, Some("\u{2}&\u{1}tab-size")),
    (
        "theme-midnight:p-2",
        true,
        Some("\u{2}&:where([data-theme=midnight] *)\u{1}padding"),
    ),
];

fn rule(ignore: &[&str]) -> Box<TailwindNoUnknownClasses> {
    let ignore = ignore
        .iter()
        .map(|&pattern| pattern.into())
        .collect::<Vec<_>>();
    Box::new(TailwindNoUnknownClasses::configured(config(), &ignore))
}

#[test]
fn reports_each_class_tailwind_does_not_generate() {
    let project = Project::new(FACTS, None);
    let source = r#"<div class="flex rounded-wer tab-4" :class="{ 'theme-midnight:p-2': dark, btn: on }">x</div>"#;
    let result = project.lint(rule(&[]), source);
    assert_eq!(
        found(source, &result),
        [
            (
                "rounded-wer",
                "Unknown Tailwind CSS class `rounded-wer`".into()
            ),
            ("btn", "Unknown Tailwind CSS class `btn`".into()),
        ]
    );
}

#[test]
fn markers_and_ignored_patterns_are_not_reported() {
    let project = Project::new(FACTS, None);
    let source = r#"<div class="group peer/field icon-home rounded-lg">x</div>"#;
    let result = project.lint(rule(&["^icon-"]), source);
    assert_eq!(found(source, &result), []);
}

#[test]
fn classes_the_component_styles_are_not_reported() {
    let project = Project::new(FACTS, None);
    let source = "<template>\n  <div class=\"btn rounded-wer\">x</div>\n</template>\n\n<style scoped>\n.btn:hover { color: red; }\n</style>\n";
    let mut registry = crate::rule::RuleRegistry::new();
    registry.register(rule(&[]));
    let result =
        crate::linter::Linter::with_registry(registry).lint_sfc(source, &project.component);
    assert_eq!(
        found(source, &result),
        [(
            "rounded-wer",
            "Unknown Tailwind CSS class `rounded-wer`".into()
        )]
    );
}

#[test]
fn an_unavailable_design_system_is_reported_once_and_checks_nothing() {
    let project = Project::new(
        &[],
        Some("tailwindcss is not installed where the entry can import it"),
    );
    let source = r#"<div class="rounded-wer">x</div>"#;
    let first = project.lint(rule(&[]), source);
    assert_eq!(
        found(source, &first),
        [(
            "rounded-wer",
            "Tailwind CSS checks are skipped: tailwindcss is not installed where the entry can import it".into()
        )]
    );
    assert_eq!(found(source, &project.lint(rule(&[]), source)), []);
}

#[test]
fn a_missing_entry_is_reported_once_and_an_unmatched_glob_is_silent() {
    let project = Project::new(FACTS, None);
    let source = r#"<div class="rounded-wer">x</div>"#;
    let missing = "src/missing-entry-for-notice.css";
    let config = config_with(TailwindEntry::Path(missing.into()));
    let result = project.lint(
        Box::new(TailwindNoUnknownClasses::configured(config.clone(), &[])),
        source,
    );
    assert_eq!(result.diagnostics.len(), 1);
    assert_eq!(
        result.diagnostics[0].message.as_str(),
        "Tailwind CSS checks are skipped: the Tailwind CSS entry `src/missing-entry-for-notice.css` was not found above this file"
    );
    let again = project.lint(
        Box::new(TailwindNoUnknownClasses::configured(config, &[])),
        source,
    );
    assert!(again.diagnostics.is_empty());

    let unmatched = config_with(TailwindEntry::Globs(vec![(
        "apps/admin/**".into(),
        "src/app.css".into(),
    )]));
    let result = project.lint(
        Box::new(TailwindNoUnknownClasses::configured(unmatched, &[])),
        source,
    );
    assert!(result.diagnostics.is_empty());
}

#[test]
fn a_glob_selects_the_entry_of_its_app() {
    let project = Project::new(FACTS, None);
    let source = r#"<div class="rounded-wer">x</div>"#;
    let globs = config_with(TailwindEntry::Globs(vec![(
        "src/**/*.vue".into(),
        "src/app.css".into(),
    )]));
    let result = project.lint(
        Box::new(TailwindNoUnknownClasses::configured(globs, &[])),
        source,
    );
    assert_eq!(
        found(source, &result),
        [(
            "rounded-wer",
            "Unknown Tailwind CSS class `rounded-wer`".into()
        )]
    );
    assert!(project.entry.is_file());
}

#[test]
fn a_template_only_host_reads_style_classes_from_the_file() {
    let project = Project::new(FACTS, None);
    std::fs::write(
        &project.component,
        "<template><div class=\"btn\">x</div></template>\n<style>\n.btn { color: red; }\n</style>\n",
    )
    .expect("component");
    let source = r#"<div class="btn rounded-wer">x</div>"#;
    let result = project.lint(rule(&[]), source);
    assert_eq!(
        found(source, &result),
        [(
            "rounded-wer",
            "Unknown Tailwind CSS class `rounded-wer`".into()
        )]
    );
}
