use super::TailwindNoRestrictedClasses;
use crate::linter::{LintResult, Linter};
use crate::rule::RuleRegistry;
use vize_l0::config::ConfigLintRuleOptions;

fn lint(source: &str, json: &str) -> LintResult {
    let options: ConfigLintRuleOptions = serde_json::from_str(json).unwrap();
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(TailwindNoRestrictedClasses::default()));
    Linter::with_registry(registry)
        .with_config_rule_options(&options)
        .lint_template(source, "Card.vue")
}

const OPTIONS: &str = r#"{
    "tailwind": {"callees": ["styles"]},
    "ecosystem/tailwind-no-restricted-classes": {"restrict": [
        {"pattern": "^(hover:)?text-red-500$", "message": "Replace $0 with a token."},
        {"pattern": "^text-red-500$"}
    ]}
}"#;

#[test]
fn spans_cover_only_restricted_tokens_and_overlaps_report_once() {
    let source = r#"<div class="é text-red-500" :class="[ok ? 'hover:text-red-500' : 'flex', {'text-red-500': ok}]" :data-x="styles('text-red-500')" />"#;
    let result = lint(source, OPTIONS);
    let tokens: Vec<_> = result
        .diagnostics
        .iter()
        .map(|diag| {
            assert!(diag.fix.is_none());
            let token = &source[diag.start as usize..diag.end as usize];
            let expected = vize_l0::cstr!("Replace {token} with a token.");
            assert_eq!(diag.help.as_deref(), Some(expected.as_str()));
            token
        })
        .collect();
    assert_eq!(
        tokens,
        [
            "text-red-500",
            "hover:text-red-500",
            "text-red-500",
            "text-red-500"
        ]
    );
}

#[test]
fn no_defaults_or_partial_token_matches() {
    assert!(
        lint(r#"<div class="text-red-500" />"#, "{}")
            .diagnostics
            .is_empty()
    );
    let source = r#"<div class="text-current text-red-500/80" :class="`text-red-500${suffix}`" :title="cn('text-red-500')" />"#;
    assert!(lint(source, OPTIONS).diagnostics.is_empty());
}

#[test]
fn invalid_patterns_are_reported_even_alongside_valid_patterns() {
    for extra in ["", r#",{"pattern":"^flex$"}"#] {
        let options = vize_l0::cstr!(
            r#"{{"ecosystem/tailwind-no-restricted-classes":{{"restrict":[{{"pattern":"["}}{extra}]}}}}"#
        );
        let result = lint(r#"<div class="flex" />"#, &options);
        assert_eq!(result.diagnostics.len(), 1 + usize::from(!extra.is_empty()));
        assert_eq!(
            result.diagnostics[0].message.as_str(),
            "Invalid Tailwind restriction pattern `[`"
        );
    }
}

#[test]
fn decoded_attributes_and_separated_operands_keep_their_authored_ranges() {
    let source = r#"<div class="flex&#32;text-red&#45;500 hover:text-red-500"
      :class="['text-red-500' + ' flex', 'flex ' + 'text-red-500', 'text-red-500' + suffix, prefix + 'text-red-500']" />"#;
    let result = lint(source, OPTIONS);
    let spans: Vec<_> = result
        .diagnostics
        .iter()
        .map(|d| &source[d.start as usize..d.end as usize])
        .collect();
    assert_eq!(
        spans,
        [
            "text-red&#45;500",
            "hover:text-red-500",
            "text-red-500",
            "text-red-500"
        ]
    );
}
