//! Full ordered packets from actual registered rules and frozen original policy.
//! Retain every observation before asserting so one failure cannot hide another
//! authored registry order or discard its complete warning/error packet.

use crate::linter::Linter;
use crate::registry::RuleRegistry;
use crate::rules::vue::ValidVOn;
use vize_compiler_jsx::JsxLang;
use vize_linter_rule::rule::Rule;

fn configured(original: bool, order: &[usize]) -> Linter {
    let (shared, frozen) = super::configured_headers::mixed_order_policies();
    let mut document_rules = vec![if original { frozen } else { shared }];
    document_rules.extend(super::original_elements::family(original));
    document_rules.push(Box::new(ValidVOn));
    let mut rules: Vec<Option<Box<dyn Rule>>> = document_rules.into_iter().map(Some).collect();
    let mut registry = RuleRegistry::new();
    for &index in order {
        registry.register(rules[index].take().unwrap());
    }
    Linter::with_registry(registry)
}

fn orders() -> Vec<Vec<usize>> {
    let mut orders = vec![];
    for document in 0..3 {
        orders.push(vec![document, 3]);
        orders.push(vec![3, document]);
    }
    for a in 0..4 {
        for b in 0..4 {
            for c in 0..4 {
                for d in 0..4 {
                    let order = vec![a, b, c, d];
                    if (0..4).all(|rule| order.iter().filter(|&&item| item == rule).count() == 1) {
                        orders.push(order);
                    }
                }
            }
        }
    }
    assert_eq!(orders.len(), 30);
    orders
}

#[test]
fn mixed_document_phase_keeps_full_original_warning_and_error_order_in_both_registry_directions() {
    let source = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/linter/mixed-document-phase-13015/Mixed.jsx.txt"
    ));
    let mut observations = vec![];
    for order in orders() {
        let actual = configured(false, &order);
        let original = configured(true, &order);
        let names: Vec<_> = original
            .rules()
            .iter()
            .map(|rule| rule.meta().name)
            .collect();
        for lang in [JsxLang::Jsx, JsxLang::Tsx] {
            let actual = actual.lint_jsx(source, "Mixed.tsx", lang);
            let expected = original.lint_jsx(source, "Mixed.tsx", lang);
            println!(
                "patina-mixed-document-packet {}",
                serde_json::json!({
                    "schema": "vize.patina.mixed-document-packet.v1",
                    "authored_rule_order": names,
                    "source": source,
                    "lang": format!("{lang:?}"),
                    "actual_complete_packet": format!("{actual:?}"),
                    "frozen_original_complete_packet": format!("{expected:?}"),
                    "original_warning_count": expected.warning_count,
                    "original_error_count": expected.error_count,
                    "original_error_rules": expected.diagnostics.iter()
                        .filter(|diagnostic| diagnostic.severity == vize_linter_rule::diagnostic::Severity::Error)
                        .map(|diagnostic| diagnostic.rule_name).collect::<Vec<_>>(),
                    "original_parser_rules": expected.diagnostics.iter()
                        .filter(|diagnostic| diagnostic.rule_name.starts_with("parser/"))
                        .map(|diagnostic| diagnostic.rule_name).collect::<Vec<_>>(),
                }),
            );
            observations.push((order.clone(), lang, actual, expected));
        }
    }
    assert_eq!(observations.len(), 60);
    for (order, lang, actual, expected) in observations {
        let expected_warnings: usize = order
            .iter()
            .map(|rule| match rule {
                0 | 2 => 3,
                1 => 2,
                3 => 0,
                _ => unreachable!(),
            })
            .sum();
        assert_eq!(
            expected.warning_count, expected_warnings,
            "missing original warnings: {order:?}/{lang:?}"
        );
        assert_eq!(
            expected.error_count, 3,
            "missing real directive errors: {order:?}/{lang:?}"
        );
        let error_rules: Vec<_> = expected
            .diagnostics
            .iter()
            .filter(|diagnostic| {
                diagnostic.severity == vize_linter_rule::diagnostic::Severity::Error
            })
            .map(|diagnostic| diagnostic.rule_name)
            .collect();
        assert_eq!(
            error_rules,
            vec!["vue/valid-v-on"; 3],
            "error witness came from another producer: {order:?}/{lang:?}"
        );
        let parser_rules: Vec<_> = expected
            .diagnostics
            .iter()
            .filter(|diagnostic| diagnostic.rule_name.starts_with("parser/"))
            .map(|diagnostic| diagnostic.rule_name)
            .collect();
        assert_eq!(parser_rules, Vec::<&str>::new());
        assert_eq!(
            format!("{actual:?}"),
            format!("{expected:?}"),
            "complete authored callback order changed: {order:?}/{lang:?}",
        );
    }
}
