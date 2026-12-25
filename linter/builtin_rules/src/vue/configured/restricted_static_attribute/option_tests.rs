use super::NoRestrictedStaticAttribute;
use serde_json::json;
use vize_linter::{Linter, RuleRegistry};
use vize_shared_lib::config::RestrictedStaticAttributes;

fn linter(options: serde_json::Value) -> Linter {
    let options: RestrictedStaticAttributes = serde_json::from_value(options).unwrap();
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(NoRestrictedStaticAttribute::from_options(
        &options,
    )));
    Linter::with_registry(registry)
}

#[test]
fn value_patterns_boolean_values_and_custom_messages_match_the_report() {
    let lint = linter(json!([
        {"key":"type","value":"/^(date|month)$/","message":"Use a date picker component."},
        {"key":"disabled","value":true}
    ]));
    let source = r#"<input type="date"/><input type="text"/><input type="month"/><input :type="'date'"/><input type/><input disabled/><input disabled="disabled"/><input disabled=""/><input type="d&#97;te"/>"#;
    let result = lint.lint_template(source, "Inputs.vue");
    assert_eq!(result.diagnostics.len(), 5, "{result:?}");
    assert_eq!(
        result
            .diagnostics
            .iter()
            .filter(|diagnostic| diagnostic.message == "Use a date picker component.")
            .count(),
        3
    );
    let native = lint.lint_native_template(source, "Inputs.vue").unwrap();
    assert_eq!(
        vize_shared_lib::cstr!("{native:?}"),
        vize_shared_lib::cstr!("{result:?}")
    );
    let twice = r#"<input type="d&amp;#97;te"/>"#;
    assert!(
        lint.lint_template(twice, "Inputs.vue")
            .diagnostics
            .is_empty()
    );
    assert!(
        lint.lint_native_template(twice, "Inputs.vue")
            .unwrap()
            .diagnostics
            .is_empty()
    );
}

#[test]
fn name_and_element_patterns_first_match_and_empty_values_follow_upstream() {
    let lint = linter(json!([
        {"key":"/^data-/i","element":"/^input$/","message":"First."},
        {"key":"data-old","message":"Second."}
    ]));
    let source = r#"<input data-old="x"/><div data-old="x"/><input :data-old="'x'"/>"#;
    let result = lint.lint_template(source, "Inputs.vue");
    assert_eq!(
        result
            .diagnostics
            .iter()
            .map(|diagnostic| diagnostic.message.as_str())
            .collect::<Vec<_>>(),
        ["First.", "Second."]
    );
    let empty = linter(json!([{"key":"type","value":""}]));
    assert_eq!(
        empty
            .lint_template(r#"<input type="text"/><input type/>"#, "Inputs.vue")
            .diagnostics
            .len(),
        2
    );
    assert!(
        linter(json!([]))
            .lint_template(source, "Inputs.vue")
            .diagnostics
            .is_empty()
    );
}

#[test]
fn reported_configuration_is_accepted_and_only_the_date_input_is_reported() {
    let source = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/linter/restricted-static-value-14655/Inputs.vue.txt"
    ));
    let options: vize_shared_lib::config::ConfigLintRuleOptions =
        serde_json::from_str(include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/linter/restricted-static-value-14655/options.json"
        )))
        .unwrap();
    let configured = options.configured_vue();
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(NoRestrictedStaticAttribute::from_options(
        configured.no_restricted_static_attribute.as_ref().unwrap(),
    )));
    let result = Linter::with_registry(registry).lint_sfc(source, "Inputs.vue");
    assert_eq!(result.diagnostics.len(), 1);
    assert_eq!(
        result.diagnostics[0].message,
        "Use a date picker component."
    );
    assert_eq!(
        result.diagnostics[0].start as usize,
        source.find("type").unwrap()
    );
}

#[test]
fn jsx_attribute_entities_are_decoded_exactly_once_and_empty_messages_use_the_default() {
    let lint = linter(json!([{"key":"type","value":"date","message":""}]));
    for (source, expected) in [
        (r#"const App = () => <input type="d&#97;te" />;"#, 1),
        (r#"const App = () => <input type="d&amp;#97;te" />;"#, 0),
    ] {
        let found = lint.lint_jsx(source, "Input.jsx", vize_compiler_jsx::JsxLang::Jsx);
        assert_eq!(found.diagnostics.len(), expected, "{found:?}");
        if expected == 1 {
            assert_eq!(
                found.diagnostics[0].message,
                "Using `type=\"date\"` is not allowed."
            );
        }
    }
}
