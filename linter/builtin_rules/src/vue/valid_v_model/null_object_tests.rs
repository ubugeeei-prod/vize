use super::ValidVModel;
use vize_linter::Linter;
use vize_linter::RuleRegistry;
fn create_linter() -> Linter {
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(ValidVModel));
    Linter::with_registry(registry)
}
use vize_linter_rule::diagnostic::Severity;
use vize_shared_lib::cstr;
#[test]
fn grouped_optional_and_null_objects_report_the_complete_expression() {
    let prefix = r#"<input aria-label="Input" v-model=""#;
    for expression in [
        "(row?.child).value",
        "((row?.child)).value",
        "(row?.child)[field]",
        "((row?.child).value).deep",
        "(null).value",
        "(read?.()).value",
        "((row?.child).value as string)",
        "(row?.child).value satisfies string",
        "(row?.child).value!",
    ] {
        let source = cstr!("{prefix}{expression}\" />");
        let result = create_linter().lint_template(source.as_str(), "test.vue");
        let actual: Vec<_> = result
            .diagnostics
            .iter()
            .map(|d| {
                (
                    d.rule_name,
                    d.severity,
                    d.message.as_str(),
                    d.start,
                    d.end,
                    d.fix.is_none(),
                )
            })
            .collect();
        assert_eq!(
            actual,
            vec![(
                "vue/valid-v-model",
                Severity::Error,
                "v-model expression may access a null or undefined object",
                u32::try_from(prefix.len()).unwrap(),
                u32::try_from(prefix.len() + expression.len()).unwrap(),
                true
            )],
            "{expression}"
        );
    }
}
#[test]
fn fallback_and_asserted_objects_keep_their_existing_acceptance() {
    let prefix = r#"<input aria-label="Input" v-model=""#;
    for expression in [
        "(row?.child ?? fallback).value",
        "(row?.child || fallback).value",
        "row.child.value",
        "((row.child)).value",
        "(row?.child as Thing).value",
        "(row?.child)!.value",
        "row[field?.name]",
    ] {
        let source = cstr!("{prefix}{expression}\" />");
        let result = create_linter().lint_template(source.as_str(), "test.vue");
        let actual: Vec<_> = result
            .diagnostics
            .iter()
            .map(|d| (d.rule_name, d.message.as_str(), d.start, d.end))
            .collect();
        assert_eq!(actual, vec![], "{expression}");
    }
}
