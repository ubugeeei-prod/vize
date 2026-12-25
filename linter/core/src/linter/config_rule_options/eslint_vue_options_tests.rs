use super::super::config::Linter;
use super::ConfigLintRuleOptions;
use crate::LintPreset;

#[test]
fn eslint_vue_compatibility_options_reach_selected_rules() {
    let source = r#"<script>
export default { z: 1, a: 2 }
</script>
<template>{{ condition ? { "quoted": value }.quoted : fallback }}</template>
<style>.card { color: red }</style>"#;
    let options: ConfigLintRuleOptions = serde_json::from_value(serde_json::json!({
        "vue/enforce-style-attribute": { "allow": ["plain", "scoped"] },
        "vue/no-restricted-syntax": { "selectors": ["ConditionalExpression"] },
        "vue/quote-props": "as-needed",
        "vue/sort-keys": {
            "order": "desc",
            "caseSensitive": true,
            "natural": false
        }
    }))
    .unwrap();
    let result = Linter::with_preset(LintPreset::Incremental)
        .with_enabled_rules(Some(vec![
            "vue/enforce-style-attribute".into(),
            "vue/no-restricted-syntax".into(),
            "vue/quote-props".into(),
            "vue/sort-keys".into(),
        ]))
        .with_config_rule_options(&options)
        .lint_sfc(source, "App.vue");
    let rules = result
        .diagnostics
        .iter()
        .map(|diagnostic| diagnostic.rule_name)
        .collect::<Vec<_>>();
    assert_eq!(
        rules,
        ["vue/no-restricted-syntax", "vue/quote-props"],
        "{:#?}",
        result.diagnostics
    );
}

#[test]
fn next_tick_style_option_selects_the_reported_style() {
    let source = "<script>
export default {
  mounted() {
    this.$nextTick(() => this.measure())
    this.$nextTick().then(() => this.measure())
  },
}
</script><template />";
    for (option, reported) in [
        (None, "$nextTick(() => this.measure())"),
        (Some("promise"), "$nextTick(() => this.measure())"),
        (Some("callback"), "$nextTick().then(() => this.measure())"),
    ] {
        let options: ConfigLintRuleOptions = match option {
            Some(style) => {
                serde_json::from_value(serde_json::json!({ "vue/next-tick-style": style })).unwrap()
            }
            None => ConfigLintRuleOptions::default(),
        };
        let result = Linter::with_preset(LintPreset::Incremental)
            .with_enabled_rules(Some(vec!["vue/next-tick-style".into()]))
            .with_config_rule_options(&options)
            .lint_sfc(source, "App.vue");
        let starts = result
            .diagnostics
            .iter()
            .map(|diagnostic| diagnostic.start as usize)
            .collect::<Vec<_>>();
        assert_eq!(
            starts,
            [source.find(reported).unwrap()],
            "{option:?}: {:#?}",
            result.diagnostics
        );
    }

    // Options alone do not enable the rule.
    let options: ConfigLintRuleOptions =
        serde_json::from_value(serde_json::json!({ "vue/next-tick-style": "callback" })).unwrap();
    let result = Linter::with_preset(LintPreset::Incremental)
        .with_enabled_rules(Some(vec!["vue/sort-keys".into()]))
        .with_config_rule_options(&options)
        .lint_sfc(source, "App.vue");
    assert_eq!(result.diagnostics.len(), 0, "{:#?}", result.diagnostics);
}

#[test]
fn binding_and_deprecated_element_options_alone_do_not_enable_their_rules() {
    let options: ConfigLintRuleOptions = serde_json::from_value(serde_json::json!({
        "html/deprecated-element": { "ignores": [] },
        "vue/no-restricted-v-bind": ["title"]
    }))
    .unwrap();
    let result = Linter::with_preset(LintPreset::Incremental)
        .with_config_rule_options(&options)
        .lint_sfc(
            "<template><center :title=\"title\" /></template>",
            "App.vue",
        );
    let rules = result
        .diagnostics
        .iter()
        .map(|diagnostic| diagnostic.rule_name)
        .filter(|rule| {
            matches!(
                *rule,
                "html/deprecated-element" | "vue/no-restricted-v-bind"
            )
        })
        .collect::<Vec<_>>();
    assert_eq!(rules, Vec::<&str>::new(), "{:#?}", result.diagnostics);
}
