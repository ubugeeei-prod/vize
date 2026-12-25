use vize_linter::{LintPreset, Linter};
use vize_shared_lib::config::ConfigLintRuleOptions;

const RULE: &str = "script/no-boolean-default";

fn lint(source: &str, policy: Option<&str>) -> vize_linter_rule::lint_result::LintResult {
    let options: ConfigLintRuleOptions = serde_json::from_value(match policy {
        Some(policy) => serde_json::json!({ "script/no-boolean-default": policy }),
        None => serde_json::json!({}),
    })
    .unwrap();
    Linter::with_preset(LintPreset::Incremental)
        .with_enabled_rules(Some(vec![RULE.into()]))
        .with_config_rule_options(&options)
        .lint_sfc(source, "BooleanDefaults.vue")
}

#[test]
fn explicit_no_default_retains_the_complete_original_diagnostics() {
    for source in [
        "<script>export default { props: { off: { type: Boolean, default: false }, on: { type: Boolean, default: true } } }</script>",
        "<script setup>defineProps({ off: { type: Boolean, default: false }, on: { type: Boolean, default: true } })</script>",
        "<script setup lang=\"ts\">withDefaults(defineProps<{ off?: boolean; on?: boolean }>(), { off: false, on: true })</script>",
        "<script setup lang=\"ts\">const { off = false, on = true } = defineProps<{ off?: boolean; on?: boolean }>()</script>",
    ] {
        let original = lint(source, None);
        let configured = lint(source, Some("no-default"));
        assert_eq!(original.diagnostics.len(), 2, "{original:#?}");
        assert_eq!(
            vize_shared_lib::cstr!("{:?}", original.diagnostics),
            vize_shared_lib::cstr!("{:?}", configured.diagnostics)
        );
        assert!(
            original
                .diagnostics
                .iter()
                .all(|diagnostic| diagnostic.fix.is_none())
        );
    }
}

#[test]
fn only_false_literals_are_allowed_and_every_other_value_keeps_its_authored_span() {
    let source = r#"<script setup lang="ts">
const marker = '😀'; const off = false;
withDefaults(defineProps<{
  good?: boolean; parentheses?: boolean; badTrue?: boolean; badUndefined?: boolean;
  badNull?: boolean; badNumber?: boolean; badString?: boolean; badFactory?: boolean;
  badIdentifier?: boolean; badAssertion?: boolean; text?: string;
}>(), {
  good: false, parentheses: (false), badTrue: true, badUndefined: undefined,
  badNull: null, badNumber: 0, badString: 'false', badFactory: () => false,
  badIdentifier: off, badAssertion: false as const, text: 'false'
});
</script>"#;
    let result = lint(source, Some("default-false"));
    let expected = [
        ("badTrue", "true"),
        ("badUndefined", "undefined"),
        ("badNull", "null"),
        ("badNumber", "0"),
        ("badString", "'false'"),
        ("badFactory", "() => false"),
        ("badIdentifier", "off"),
        ("badAssertion", "false as const"),
    ];
    assert_eq!(result.diagnostics.len(), expected.len(), "{result:#?}");
    for (diagnostic, (name, expression)) in result.diagnostics.iter().zip(expected) {
        let prefix = vize_shared_lib::cstr!("{name}: ");
        let start = source.find(prefix.as_str()).unwrap() + prefix.len();
        assert_eq!(
            (diagnostic.start, diagnostic.end),
            (start as u32, (start + expression.len()) as u32)
        );
        assert_eq!(
            diagnostic.message,
            "Boolean prop should only be defaulted to false."
        );
        assert!(diagnostic.fix.is_none());
    }
}

#[test]
fn runtime_props_and_destructure_defaults_use_the_same_policy() {
    for source in [
        "<script>export default { props: { good: { type: Boolean, default: false }, bad: { type: Boolean, default: true }, union: { type: [Boolean, String], default: true }, text: { type: String, default: 'false' } } }</script>",
        "<script setup>defineProps({ good: { type: Boolean, default: false }, bad: { type: Boolean, default: true }, union: { type: [Boolean, String], default: true } })</script>",
        "<script setup lang=\"ts\">const { good = false, bad = true } = defineProps<{ good?: boolean; bad?: boolean }>()</script>",
    ] {
        let result = lint(source, Some("default-false"));
        assert_eq!(result.diagnostics.len(), 1, "{result:#?}");
        let span = &result.diagnostics[0];
        assert_eq!(&source[span.start as usize..span.end as usize], "true");
    }
}

#[test]
fn duplicate_runtime_defaults_cannot_hide_a_non_false_value() {
    for source in [
        "<script>export default { props: { enabled: { type: Boolean, default: false, default: true, 'default': undefined } } }</script>",
        "<script setup>defineProps({ enabled: { type: Boolean, default: false, default: true, 'default': undefined } })</script>",
    ] {
        let result = lint(source, Some("default-false"));
        let expressions = result
            .diagnostics
            .iter()
            .map(|diagnostic| &source[diagnostic.start as usize..diagnostic.end as usize])
            .collect::<Vec<_>>();
        assert_eq!(expressions, ["true", "undefined"], "{result:#?}");

        let original = lint(source, Some("no-default"));
        assert_eq!(original.diagnostics.len(), 1, "{original:#?}");
        let diagnostic = &original.diagnostics[0];
        assert_eq!(
            &source[diagnostic.start as usize..diagnostic.end as usize],
            "false"
        );
    }
}

#[test]
fn shared_defaults_in_the_sibling_script_keep_the_owning_block_offset() {
    let source = "<script lang=\"ts\">\r\nexport interface Props { off?: boolean; on?: boolean }\r\nconst marker = '😀';\r\nconst defaults = { off: false, on: true };\r\n</script>\r\n<script setup lang=\"ts\">\r\nwithDefaults(defineProps<Props>(), { ...defaults });\r\n</script>";
    let result = lint(source, Some("default-false"));
    assert_eq!(result.diagnostics.len(), 1, "{result:#?}");
    let diagnostic = &result.diagnostics[0];
    assert_eq!(diagnostic.start as usize, source.find("true").unwrap());
    assert_eq!(
        &source[diagnostic.start as usize..diagnostic.end as usize],
        "true"
    );
}

#[test]
fn an_option_does_not_enable_an_unselected_rule() {
    let options: ConfigLintRuleOptions =
        serde_json::from_str(r#"{"script/no-boolean-default":"default-false"}"#).unwrap();
    let result = Linter::with_preset(LintPreset::Incremental)
        .with_enabled_rules(Some(vec![]))
        .with_config_rule_options(&options)
        .lint_sfc(
            "<script>export default { props: { bad: { type: Boolean, default: true } } }</script>",
            "Disabled.vue",
        );
    assert!(result.diagnostics.is_empty(), "{result:#?}");
}
