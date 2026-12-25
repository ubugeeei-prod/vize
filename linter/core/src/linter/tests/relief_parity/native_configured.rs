//! Actual configured native callbacks preserve the original document packets.

use super::linter;
use crate::registry::RuleRegistry;
use crate::rules::opinionated::vue::NoInlineStyle;
use crate::rules::vapor::NoInlineTemplate;
use crate::rules::vue::ComponentFileNameCasing;
use crate::rules::vue::configured::{NoRestrictedHtmlElements, NoRestrictedStaticAttribute};
use crate::{HelpLevel, LintDiagnostic, LintResult, Linter, Locale, Severity};
use vize_linter_rule::native::template::NativeTemplateLintRefusal as Refusal;
use vize_linter_rule::rule::Rule;
use vize_shared_lib::{Allocator, config::ConfigLintRuleOptions};

mod order;

const STATIC: &str = "vue/no-restricted-static-attribute";
const HTML: &str = "vue/no-restricted-html-elements";

fn family() -> Vec<Box<dyn Rule>> {
    let parsed: ConfigLintRuleOptions = serde_json::from_value(serde_json::json!({
        "vue/no-restricted-static-attribute": ["legacy", "data-old", "other:legacy"],
        "vue/no-restricted-html-elements": [
            "div",
            { "element": ["span", "input"], "message": "Use a supported element." },
            { "element": "div", "message": "Never reached." },
            { "element": "section", "message": "" }
        ]
    }))
    .unwrap();
    let options = parsed.configured_vue();
    vec![
        Box::new(NoRestrictedStaticAttribute::from_options(
            options.no_restricted_static_attribute.as_ref().unwrap(),
        )),
        Box::new(NoRestrictedHtmlElements::from_options(
            options.no_restricted_html_elements.as_ref().unwrap(),
        )),
    ]
}

fn combined(rules: Vec<Box<dyn Rule>>) -> Linter {
    let mut registry = RuleRegistry::new();
    for rule in rules {
        registry.register(rule);
    }
    Linter::with_registry(registry)
}

const CLEAN_ATTRIBUTE_SOURCE: &str = r#"<div class="x"><span>日本語😀</span><input/></div>"#;

const SOURCES: &[&str] = &[
    r#"<div title="日本語😀" legacy = "x"><span data-old/></div>"#,
    r#"<div legacy :legacy="value" v-bind:legacy.prop="value" :[field]="value"/>"#,
    r#"<section><span LEGACY other:legacy='a&amp;b'/><input data-old=""/></section>"#,
    CLEAN_ATTRIBUTE_SOURCE,
    "<div legacy/>\r\n<span legacy = '雪😀'/>",
];

#[test]
fn native_configured_callbacks_keep_complete_localized_policy_and_reused_arena_packets() {
    for rule in family() {
        let name = rule.meta().name;
        for locale in [Locale::En, Locale::Ja, Locale::Zh] {
            for help in [HelpLevel::Full, HelpLevel::Short, HelpLevel::None] {
                for severity in [Severity::Warning, Severity::Error] {
                    let configured = linter(
                        family()
                            .into_iter()
                            .find(|rule| rule.meta().name == name)
                            .unwrap(),
                    )
                    .with_locale(locale)
                    .with_help_level(help)
                    .with_rule_severity_overrides(vec![(name.into(), severity)]);
                    let arena = Allocator::new();
                    for source in SOURCES {
                        let expected = configured.lint_template(source, "/元/Exact.vue");
                        if name == STATIC && *source == CLEAN_ATTRIBUTE_SOURCE {
                            assert!(expected.diagnostics.is_empty());
                        } else {
                            assert!(!expected.diagnostics.is_empty(), "{name}: {source}");
                        }
                        assert!(expected.diagnostics.iter().all(|d| d.help.is_none()));
                        for actual in [
                            configured
                                .lint_native_template(source, "/元/Exact.vue")
                                .unwrap(),
                            configured
                                .lint_native_template_with_allocator(
                                    &arena,
                                    source,
                                    "/元/Exact.vue",
                                )
                                .unwrap(),
                            configured
                                .lint_native_template(source, "/元/Exact.vue")
                                .unwrap(),
                        ] {
                            assert_eq!(
                                format!("{actual:?}"),
                                format!("{expected:?}"),
                                "{name}: {source}"
                            );
                        }
                    }
                }
            }
        }
    }
}

#[test]
fn two_document_rules_keep_fixed_complete_name_only_and_opening_packets() {
    let source = "<div legacy='x'><span data-old/></div>";
    let configured = combined(family());
    let expected = LintResult {
        filename: "Exact.vue".into(),
        diagnostics: vec![
            LintDiagnostic::warn(STATIC, "Using `legacy` is not allowed.", 5, 11),
            LintDiagnostic::warn(STATIC, "Using `data-old` is not allowed.", 22, 30),
            LintDiagnostic::warn(HTML, "Unexpected use of forbidden element div.", 0, 16),
            LintDiagnostic::warn(HTML, "Use a supported element.", 16, 32),
        ],
        error_count: 0,
        warning_count: 4,
    };
    for actual in [
        configured.lint_template(source, "Exact.vue"),
        configured
            .lint_native_template(source, "Exact.vue")
            .unwrap(),
    ] {
        assert_eq!(format!("{actual:?}"), format!("{expected:?}"));
    }
}

#[test]
fn mixed_root_document_and_element_callbacks_keep_the_original_phase_and_registry_order() {
    let source = "<div style='x' legacy><span style='y' data-old/></div>";
    for reverse in [false, true] {
        let mut rules = family();
        rules.insert(1, Box::new(ComponentFileNameCasing));
        rules.insert(0, Box::new(NoInlineStyle));
        if reverse {
            rules.reverse();
        }
        let configured = combined(rules);
        let expected = configured.lint_template(source, "/元/myComponent.vue");
        assert!(
            expected
                .diagnostics
                .iter()
                .any(|d| d.rule_name == "vue/component-file-name-casing")
        );
        assert!(
            expected
                .diagnostics
                .iter()
                .any(|d| d.rule_name == "vue/no-inline-style")
        );
        assert_eq!(
            format!(
                "{:?}",
                configured
                    .lint_native_template(source, "/元/myComponent.vue")
                    .unwrap()
            ),
            format!("{expected:?}"),
            "reverse={reverse}",
        );
    }
}

#[test]
fn selection_and_strict_intersection_keep_the_actual_callbacks_and_whole_input_limits() {
    for configured in [
        combined(family()),
        combined(family()).with_disabled_rules(vec![STATIC.into()]),
        combined(family()).with_enabled_rules(Some(vec![])),
    ] {
        let source = "<div legacy><span data-old/></div>";
        assert_eq!(
            format!(
                "{:?}",
                configured
                    .lint_native_template(source, "Exact.vue")
                    .unwrap()
            ),
            format!("{:?}", configured.lint_template(source, "Exact.vue")),
        );
    }
    let mut rules = family();
    rules.push(Box::new(NoInlineTemplate));
    let strict = combined(rules);
    assert!(matches!(
        strict.lint_native_template("<div legacy :legacy='value'/>", "Exact.vue"),
        Err(Refusal::UnsupportedAttribute { .. })
    ));
    let configured = combined(family());
    for source in [
        "<div legacy/><!-- later -->",
        "<div legacy @click='handler'/>",
        "<div legacy><p/></div>",
        "<div legacy>{{ value }}</div>",
        "<div legacy v-pre/>",
        "<div legacy legacy/>",
        "<div legacy='unterminated/>",
        "<div legacy><Comp/></div>",
        "<svg legacy/>",
    ] {
        assert!(
            configured
                .lint_native_template(source, "Exact.vue")
                .is_err(),
            "{source}"
        );
    }
}
