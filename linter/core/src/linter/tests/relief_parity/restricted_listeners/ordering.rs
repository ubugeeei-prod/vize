//! Keep listener document warnings and genuine directive errors in one phase.

use super::{RULE, policies};
use crate::linter::{LintResult, Linter};
use crate::registry::RuleRegistry;
use crate::rules::vue::ValidVOn;
use vize_compiler_jsx::JsxLang;
use vize_linter_rule::rule::Rule;

fn configured(original: bool, listener_first: bool) -> Linter {
    let (actual, frozen) =
        policies(r#"{"vue/no-restricted-v-on":[{"argument":"click","modifiers":["capture"]}]}"#);
    let listener = if original { frozen } else { actual };
    let directive: Box<dyn Rule> = Box::new(ValidVOn);
    let rules = if listener_first {
        vec![listener, directive]
    } else {
        vec![directive, listener]
    };
    let mut registry = RuleRegistry::new();
    for rule in rules {
        registry.register(rule);
    }
    Linter::with_registry(registry)
}

fn record(
    observations: &mut Vec<(LintResult, LintResult)>,
    source: &str,
    case: (&str, bool),
    actual: LintResult,
    original: LintResult,
) {
    println!(
        "patina-listener-order-packet {}",
        serde_json::json!({
            "schema": "vize.patina.listener-order-packet.v1",
            "listener_first": case.1,
            "lang": case.0,
            "source": source,
            "actual_complete_packet": format!("{actual:?}"),
            "frozen_original_complete_packet": format!("{original:?}"),
        })
    );
    observations.push((actual, original));
}

#[test]
fn listener_warnings_keep_original_order_with_real_directive_errors_in_both_registry_directions() {
    let source = "const A = () => <div onClickCapture={h} v-on:click><span onClickCapture={h} v-on:click><div onClickCapture={h} v-on:click/></span></div>;";
    let mut observations = vec![];
    for listener_first in [false, true] {
        let template = "<div @click.capture='h' @click><span @click.capture='h' @click><div @click.capture='h' @click/></span></div>";
        let sfc = format!("<template>{template}</template>");
        let actual = configured(false, listener_first);
        let original = configured(true, listener_first);
        record(
            &mut observations,
            template,
            ("Vue", listener_first),
            actual.lint_template(template, "Order.vue"),
            original.lint_template(template, "Order.vue"),
        );
        record(
            &mut observations,
            &sfc,
            ("Sfc", listener_first),
            actual.lint_sfc(&sfc, "Order.vue"),
            original.lint_sfc(&sfc, "Order.vue"),
        );
        for lang in [JsxLang::Jsx, JsxLang::Tsx] {
            let actual = configured(false, listener_first).lint_jsx(source, "Order.tsx", lang);
            let original = configured(true, listener_first).lint_jsx(source, "Order.tsx", lang);
            record(
                &mut observations,
                source,
                (&format!("{lang:?}"), listener_first),
                actual,
                original,
            );
        }
    }
    assert_eq!(observations.len(), 8);
    for (actual, original) in observations {
        assert_eq!((original.warning_count, original.error_count), (3, 3));
        assert_eq!(original.diagnostics.len(), 6);
        let warnings: Vec<_> = original
            .diagnostics
            .iter()
            .filter(|diagnostic| diagnostic.severity == crate::Severity::Warning)
            .map(|diagnostic| diagnostic.rule_name)
            .collect();
        let errors: Vec<_> = original
            .diagnostics
            .iter()
            .filter(|diagnostic| diagnostic.severity == crate::Severity::Error)
            .map(|diagnostic| diagnostic.rule_name)
            .collect();
        assert_eq!(warnings, vec![RULE; 3]);
        assert_eq!(errors, vec!["vue/valid-v-on"; 3]);
        assert_eq!(format!("{actual:?}"), format!("{original:?}"));
    }
}
