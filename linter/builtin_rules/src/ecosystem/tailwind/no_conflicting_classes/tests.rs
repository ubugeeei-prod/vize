use super::TailwindNoConflictingClasses;
use crate::ecosystem::tailwind::test_support::{Project, Seed, config, found};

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

fn module_linter(
    project: &Project,
    callees: Option<Vec<vize_shared_lib::String>>,
) -> vize_linter::Linter {
    use vize_linter::RuleRegistry;
    use vize_shared_lib::config::{TailwindEntry, TailwindSettings};
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(TailwindNoConflictingClasses::configured(
        super::TailwindConfig::new(&TailwindSettings {
            entry: Some(TailwindEntry::Path(
                project.entry.to_string_lossy().as_ref().into(),
            )),
            callees,
        }),
    )));
    vize_linter::Linter::with_registry(registry)
}

#[test]
fn standalone_helpers_use_the_configured_instance_and_authored_ranges() {
    let project = Project::new(FACTS, None);
    let linter = module_linter(&project, Some(vec!["tw".into()]));
    let source = "// 雪🌸\nexport const badge = ui.tw(['p-2 p-4', active && 'shadow shadow-lg']);\ncn('p-2 p-4');\n";
    let result = linter.lint_script(source, &project.component.replace(".vue", ".ts"));
    assert_eq!(
        found(source, &result),
        [
            ("p-4", "`p-4` overrides `p-2`: both set `padding`".into()),
            (
                "shadow-lg",
                "`shadow-lg` overrides `shadow`: both set `box-shadow`".into()
            ),
        ]
    );
    assert!(
        result
            .diagnostics
            .iter()
            .all(|diagnostic| diagnostic.fix.is_none())
    );
}

#[test]
fn standalone_helpers_refuse_partial_escaped_unrelated_and_cross_value_classes() {
    let project = Project::new(FACTS, None);
    let linter = module_linter(&project, None);
    for source in [
        "const text = 'p-2 p-4'; /* cn('p-2 p-4') */",
        "other('p-2 p-4');",
        r"cn('p-2 p-\u0034');",
        "cn(`p-2 p-${size}`);",
        "cn('p-2', big && 'p-4');",
        "cn('p-2 hover:p-4 px-4');",
        "cn('p-2 p-2');",
        "cn('p-2 p-4'", // Invalid programs fail closed in the shared parser.
    ] {
        assert_eq!(
            found(source, &linter.lint_script(source, &project.component)),
            [],
            "{source}"
        );
    }
}

#[test]
fn standalone_module_paths_policy_and_suppressions_are_retained() {
    use vize_linter_rule::diagnostic::{HelpLevel, Severity};
    use vize_shared_lib::config::TailwindEntry;
    let project = Project::new(FACTS, None);
    let mut registry = vize_linter::RuleRegistry::new();
    registry.register(Box::new(TailwindNoConflictingClasses::configured(
        crate::ecosystem::tailwind::test_support::config_with(TailwindEntry::Globs(vec![(
            "src/**/*.ts".into(),
            "src/app.css".into(),
        )])),
    )));
    let linter = vize_linter::Linter::with_registry(registry)
        .with_help_level(HelpLevel::None)
        .with_rule_severity_overrides(vec![(super::META.name.into(), Severity::Error)]);
    let source = "cn('p-2 p-4');";
    let filename = project.component.replace(".vue", ".ts");
    let result = linter.lint_script(source, &filename);
    assert_eq!(result.error_count, 1);
    assert_eq!(result.warning_count, 0);
    assert!(result.diagnostics[0].help.is_none());
    assert!(
        linter
            .lint_script(source, &filename.replace(".ts", ".js"))
            .diagnostics
            .is_empty()
    );
    let suppressed =
        "// eslint-disable-next-line ecosystem/tailwind-no-conflicting-classes\ncn('p-2 p-4');";
    assert!(
        linter
            .lint_script(suppressed, &filename)
            .diagnostics
            .is_empty()
    );
    let off = linter.with_disabled_rules(vec![super::META.name.into()]);
    assert!(off.lint_script(source, &filename).diagnostics.is_empty());
}

#[test]
fn standalone_tsx_directives_are_applied_once_by_the_module_owner() {
    let project = Project::new(FACTS, None);
    let linter = module_linter(&project, None).with_report_unused_disable_directives(true);
    let filename = project.component.replace(".vue", ".tsx");
    let source =
        "// eslint-disable-next-line ecosystem/tailwind-no-conflicting-classes\ncn('p-2 p-4');";
    // The directive suppresses a real finding, so it is used. An inner JSX
    // context must not consume it before the module's usage accounting.
    assert_eq!(found(source, &linter.lint_script(source, &filename)), []);
    // The CLI routes `.tsx` through the JSX owner, which applies the same
    // directive once and still honours --no-inline-config.
    let tsx = vize_compiler_jsx::JsxLang::Tsx;
    assert_eq!(found(source, &linter.lint_jsx(source, &filename, tsx)), []);
    let prepared = linter.prepare_jsx(source, &filename, tsx);
    let prepared = vize_linter::Linter::lint_prepared_batch(vec![(&linter, prepared)]);
    assert_eq!(prepared.len(), 1);
    assert_eq!(found(source, &prepared[0]), []);
    let unfiltered = linter.with_no_inline_config(true);
    let expected = [(
        "p-4",
        std::string::String::from("`p-4` overrides `p-2`: both set `padding`"),
    )];
    assert_eq!(
        found(source, &unfiltered.lint_script(source, &filename)),
        expected
    );
    assert_eq!(
        found(source, &unfiltered.lint_jsx(source, &filename, tsx)),
        expected
    );
    let prepared = unfiltered.prepare_jsx(source, &filename, tsx);
    let prepared = vize_linter::Linter::lint_prepared_batch(vec![(&unfiltered, prepared)]);
    assert_eq!(prepared.len(), 1);
    assert_eq!(found(source, &prepared[0]), expected);
}
