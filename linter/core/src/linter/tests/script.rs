use super::{LintPreset, Linter};

#[test]
fn test_lint_sfc_opinionated_reports_no_next_tick_when_rule_is_enabled() {
    let result = Linter::with_preset(LintPreset::Opinionated)
        .with_additional_rules(vec!["script/no-next-tick".into()])
        .lint_sfc(
            r#"<script setup lang="ts">
import { nextTick } from 'vue'

await nextTick()
</script>
"#,
            "test.vue",
        );
    assert!(
        result
            .diagnostics
            .iter()
            .any(|d| d.rule_name == "script/no-next-tick"),
        "explicit script/no-next-tick should still report, got {:?}",
        result.diagnostics
    );
}

#[test]
fn non_vapor_composable_allows_get_current_instance_in_bundled_presets() {
    let source = r#"import { getCurrentInstance } from "vue";

export const useInstanceProxy = () => {
  const instance = getCurrentInstance();
  return instance?.proxy;
};
"#;
    for preset in [LintPreset::HappyPath, LintPreset::Opinionated] {
        let result =
            Linter::with_preset(preset).lint_script(source, "src/composables/useInstance.ts");
        assert!(
            result
                .diagnostics
                .iter()
                .all(|diagnostic| diagnostic.rule_name != "script/no-get-current-instance"),
            "{preset:?}: {:?}",
            result.diagnostics
        );
    }
}

#[test]
fn explicitly_enabled_get_current_instance_rule_runs_on_plain_script() {
    let source = "import { getCurrentInstance } from 'vue'; getCurrentInstance();";
    let result = Linter::with_preset(LintPreset::Opinionated)
        .with_additional_rules(vec!["script/no-get-current-instance".into()])
        .lint_script(source, "src/composables/useInstance.ts");
    assert_eq!(
        result
            .diagnostics
            .iter()
            .filter(|diagnostic| diagnostic.rule_name == "script/no-get-current-instance")
            .count(),
        2,
        "{:?}",
        result.diagnostics
    );
}

#[test]
fn project_vapor_mode_runs_get_current_instance_rule_on_plain_script() {
    let source = "import { getCurrentInstance } from 'vue'; getCurrentInstance();";
    let result = Linter::with_preset(LintPreset::Opinionated)
        .with_vapor_mode(Some(true))
        .lint_script(source, "src/composables/useInstance.ts");
    assert!(
        result
            .diagnostics
            .iter()
            .any(|diagnostic| diagnostic.rule_name == "script/no-get-current-instance"),
        "{:?}",
        result.diagnostics
    );
}

#[test]
fn lint_script_allows_generated_default_exported_data_objects() {
    let source = r##"
/**
 * Do not edit directly, this file was auto-generated.
 */
export default {
  color: {
    white: { value: "#ffffff" },
    primary: { value: "#4bc4cc" },
  },
};
"##;
    let result = Linter::with_preset(LintPreset::Opinionated).lint_script(source, "tokens.js");

    assert_eq!(result.error_count, 0, "{:?}", result.diagnostics);
    assert!(
        result
            .diagnostics
            .iter()
            .all(|diagnostic| diagnostic.rule_name != "script/no-options-api")
    );
}

#[test]
fn lint_script_allows_plain_config_object_with_option_like_keys() {
    let source = r#"
const config = {
  ssg: { siteName: "docs" },
  data: { items: [] }
};

export default config;
"#;
    let result = Linter::with_preset(LintPreset::Opinionated).lint_script(source, "site.config.ts");

    assert_eq!(result.error_count, 0, "{:?}", result.diagnostics);
    assert!(
        result
            .diagnostics
            .iter()
            .all(|diagnostic| diagnostic.rule_name != "script/no-options-api")
    );
}

#[test]
fn plain_module_eslint_disable_suppresses_one_component_per_file() {
    let open = "export const A = defineComponent({});\nexport const B = defineComponent({});\n";
    let reported = Linter::with_preset(LintPreset::Opinionated).lint_script(open, "probes.ts");
    assert_eq!(
        reported
            .diagnostics
            .iter()
            .filter(|diagnostic| diagnostic.rule_name == "script/one-component-per-file")
            .count(),
        2,
        "{:?}",
        reported.diagnostics
    );

    let source = "/* eslint-disable script/one-component-per-file */\n\
export const A = defineComponent({});\n\
export const B = defineComponent({});\n";
    let suppressed = Linter::with_preset(LintPreset::Opinionated).lint_script(source, "probes.ts");
    assert!(
        suppressed
            .diagnostics
            .iter()
            .all(|diagnostic| diagnostic.rule_name != "script/one-component-per-file"),
        "{:?}",
        suppressed.diagnostics
    );
    assert_eq!(
        suppressed
            .diagnostics
            .iter()
            .filter(
                |diagnostic| diagnostic.severity == vize_linter_rule::diagnostic::Severity::Warning
            )
            .count(),
        suppressed.warning_count
    );
}

#[test]
fn plain_module_unused_disable_uses_the_final_script_diagnostic_stream() {
    let source = "/* eslint-disable script/one-component-per-file */\n\
export const A = defineComponent({});\n";
    let result = Linter::with_preset(LintPreset::Opinionated)
        .with_enabled_rules(Some(vec![
            "vue/comment-directive".into(),
            "script/one-component-per-file".into(),
        ]))
        .with_report_unused_disable_directives(true)
        .lint_script(source, "single.ts");

    assert_eq!(result.diagnostics.len(), 1, "{:?}", result.diagnostics);
    assert_eq!(result.diagnostics[0].rule_name, "vue/comment-directive");
    assert_eq!(
        result.diagnostics[0].message,
        "Unused eslint-disable directive (no problems were reported from 'script/one-component-per-file')."
    );
}

#[test]
fn plain_module_vize_alias_does_not_enter_unused_reporting() {
    let source = "// vize-disable-next-line script/one-component-per-file\n\
export const A = defineComponent({});\n";
    let result = Linter::with_preset(LintPreset::Opinionated)
        .with_enabled_rules(Some(vec![
            "vue/comment-directive".into(),
            "script/one-component-per-file".into(),
        ]))
        .with_report_unused_disable_directives(true)
        .lint_script(source, "single.ts");

    assert!(result.diagnostics.is_empty(), "{:?}", result.diagnostics);
}

#[test]
fn eslint_vue_require_default_prop_alias_suppresses_script_rule() {
    let source = r#"<script>
export default {
  props: {
    // eslint-disable-next-line vue/require-default-prop
    item: { type: Object }
  }
}
</script>"#;
    let result = Linter::new()
        .with_enabled_rules(Some(vec!["script/require-default-prop".into()]))
        .lint_sfc(source, "probe.vue");
    assert!(result.diagnostics.is_empty(), "{:?}", result.diagnostics);
}
