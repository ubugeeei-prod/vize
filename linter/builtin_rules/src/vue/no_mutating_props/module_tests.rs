//! Standalone callbacks retain Vue ownership, lexical scope and actual options.

mod ownership;

use super::NoMutatingProps;
use serde_json::{Value, json};
use vize_linter::{Linter, RuleRegistry};
use vize_linter_rule::{diagnostic::Severity, lint_result::LintResult};
use vize_shared_lib::cstr;

const RULE: &str = "vue/no-mutating-props";
const HELP: &str = "Use a local ref or emit an event instead of mutating props directly";

macro_rules! fixture {
    ($name:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/linter/standalone-props-mutations/",
            $name
        ))
    };
}

fn configured(shallow_only: bool) -> Linter {
    Linter::new()
        .with_enabled_rules(Some(vec![RULE.into()]))
        .with_no_mutating_props_options(vize_linter::rules::NoMutatingPropsOptions { shallow_only })
}

fn packet(result: &LintResult) -> Value {
    let diagnostics: Vec<_> = result.diagnostics.iter().map(|diagnostic| json!({
        "rule": diagnostic.rule_name, "severity": diagnostic.severity,
        "message": diagnostic.message.as_str(), "start": diagnostic.start, "end": diagnostic.end,
        "help": diagnostic.help.as_deref(),
        "labels": diagnostic.labels.iter().map(|label| json!({"message":label.message.as_str(),"start":label.start,"end":label.end})).collect::<Vec<_>>(),
        "fix": diagnostic.fix.as_ref(),
    })).collect();
    json!({"filename":result.filename.as_str(),"errorCount":result.error_count,"warningCount":result.warning_count,"diagnostics":diagnostics})
}

fn finding(source: &str, operation: &str, target: &str) -> Value {
    let start = source.find(operation).unwrap();
    json!({"rule":RULE,"severity":"error","start":start,"end":start+operation.len(),
        "message":cstr!("Unexpected mutation of prop '{target}'").as_str(),
        "help":HELP,"labels":[],"fix":null})
}

fn expected(filename: &str, diagnostics: Vec<Value>) -> Value {
    json!({"filename":filename,"errorCount":diagnostics.len(),"warningCount":0,"diagnostics":diagnostics})
}

fn tsx(linter: &Linter, source: &str, filename: &str) -> LintResult {
    linter.lint_jsx(source, filename, vize_compiler_jsx::JsxLang::Tsx)
}

#[test]
fn pinned_tsx_setup_mutation_keeps_exact_service_and_cli_packets() {
    let source = fixture!("SetupMutation.tsx.txt");
    let result = tsx(&configured(false), source, "Mutation.tsx");
    assert_eq!(
        packet(&result),
        expected(
            "Mutation.tsx",
            vec![finding(source, "props.open = false", "props.open")]
        )
    );
    let output = vize_linter::format_results(
        &[result],
        &[("Mutation.tsx".into(), source.into())],
        vize_linter::OutputFormat::Json,
    );
    assert_eq!(
        serde_json::from_str::<Value>(&output).unwrap(),
        json!([{
            "file":"Mutation.tsx","errorCount":1,"warningCount":0,"messages":[{
                "ruleId":RULE,"ruleDocsPath":"docs/content/rules/reference/vue-no-mutating-props.md","severity":2,
                "message":"[vize:vue/no-mutating-props] Unexpected mutation of prop 'props.open'",
                "line":5,"column":43,"endLine":5,"endColumn":61,"help":HELP
            }]
        }])
    );
}

#[test]
fn plain_modules_and_real_named_or_escaped_vue_factories_are_owned() {
    let plain = fixture!("PlainModule.ts.txt");
    assert_eq!(
        packet(&configured(false).lint_script(plain, "Mutation.ts")),
        expected(
            "Mutation.ts",
            vec![finding(plain, "props.open = false", "props.open")]
        )
    );
    for (source, filename) in [
        (fixture!("NamedComponent.tsx.txt"), "Named.tsx"),
        (fixture!("EscapedImport.tsx.txt"), "Escaped.tsx"),
        (fixture!("Namespace.tsx.txt"), "Namespace.tsx"),
        (fixture!("QuotedNamespace.tsx.txt"), "Quoted.tsx"),
    ] {
        assert_eq!(
            packet(&tsx(&configured(false), source, filename)),
            expected(
                filename,
                vec![finding(source, "props.open = false", "props.open")]
            )
        );
    }
}

#[test]
fn bare_configs_foreign_factories_and_shadowed_props_are_clean() {
    let plain = fixture!("BareConfig.ts.txt");
    assert_eq!(
        packet(&configured(false).lint_script(plain, "Config.ts")),
        expected("Config.ts", vec![])
    );
    for (source, filename) in [
        (fixture!("NonVueSetup.tsx.txt"), "Foreign.tsx"),
        (fixture!("ForeignNamespace.tsx.txt"), "ForeignNamespace.tsx"),
        (fixture!("LocalNamespace.tsx.txt"), "LocalNamespace.tsx"),
        (fixture!("ShadowedProps.tsx.txt"), "Shadowed.tsx"),
        (fixture!("SameNameLocal.tsx.txt"), "Local.tsx"),
        (fixture!("ReboundProps.tsx.txt"), "ReboundProps.tsx"),
        (fixture!("ReboundValues.tsx.txt"), "ReboundValues.tsx"),
        (fixture!("RestCopy.tsx.txt"), "RestCopy.tsx"),
    ] {
        assert_eq!(
            packet(&tsx(&configured(false), source, filename)),
            expected(filename, vec![])
        );
    }
}

#[test]
fn the_actual_configured_instance_owns_shallow_policy_activation_and_severity() {
    let source = fixture!("Shallow.tsx.txt");
    let deep = finding(source, "props.state.count++", "props.state.count");
    let direct = finding(source, "props.open = false", "props.open");
    assert_eq!(
        packet(&tsx(&configured(false), source, "Shallow.tsx")),
        expected("Shallow.tsx", vec![deep, direct.clone()])
    );
    assert_eq!(
        packet(&tsx(&configured(true), source, "Shallow.tsx")),
        expected("Shallow.tsx", vec![direct.clone()])
    );
    assert_eq!(
        packet(&tsx(
            &configured(false).with_disabled_rules(vec![RULE.into()]),
            source,
            "Shallow.tsx"
        )),
        expected("Shallow.tsx", vec![])
    );
    let mut warning = direct;
    warning["severity"] = json!("warning");
    let actual = tsx(
        &configured(true).with_rule_severity_overrides(vec![(RULE.into(), Severity::Warning)]),
        source,
        "Warning.tsx",
    );
    assert_eq!(
        packet(&actual),
        json!({"filename":"Warning.tsx","errorCount":0,"warningCount":1,"diagnostics":[warning]})
    );
}

#[test]
fn ordinary_script_callbacks_do_not_run_for_a_same_named_metadata_only_rule() {
    struct Namesake;
    impl vize_linter_rule::rule::Rule for Namesake {
        fn meta(&self) -> &'static vize_linter_rule::rule::RuleMeta {
            vize_linter_rule::rule::Rule::meta(&NoMutatingProps::default())
        }
    }
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(Namesake));
    let source = fixture!("SetupMutation.tsx.txt");
    assert_eq!(
        packet(&tsx(
            &Linter::with_registry(registry),
            source,
            "Namesake.tsx"
        )),
        expected("Namesake.tsx", vec![])
    );
}

#[test]
fn compiler_macro_destructuring_keeps_its_distinct_readonly_policy() {
    let source = "<script setup>const { open } = defineProps(['open']); open = false;</script>";
    let mut diagnostic = finding(source, "open = false", "open");
    diagnostic["message"] = json!("Unexpected mutation of prop 'open' in <script setup>");
    assert_eq!(
        packet(&configured(false).lint_sfc(source, "Macro.vue")),
        expected("Macro.vue", vec![diagnostic])
    );
}

#[test]
fn destructured_object_members_still_follow_the_configured_shallow_policy() {
    let source = fixture!("DestructuredDeep.tsx.txt");
    assert_eq!(
        packet(&tsx(&configured(false), source, "Destructured.tsx")),
        expected(
            "Destructured.tsx",
            vec![finding(source, "state.count++", "state.count")]
        )
    );
    assert_eq!(
        packet(&tsx(&configured(true), source, "Destructured.tsx")),
        expected("Destructured.tsx", vec![])
    );
}

#[test]
fn ordinary_sfc_setup_parameter_copies_are_local_too() {
    let source = "<script>import { defineComponent } from 'vue'; export default defineComponent({ props: { open: Boolean }, setup({ open }) { open = false; return null } })</script>";
    assert_eq!(
        packet(&configured(false).lint_sfc(source, "Copy.vue")),
        expected("Copy.vue", vec![])
    );
}

#[test]
fn setup_rest_copies_keep_shared_nested_values_and_shallow_policy() {
    let source = fixture!("RestDeep.tsx.txt");
    assert_eq!(
        packet(&tsx(&configured(false), source, "RestDeep.tsx")),
        expected(
            "RestDeep.tsx",
            vec![
                finding(source, "local.state.count++", "local.state.count"),
                finding(
                    source,
                    "(local as any).state.count++",
                    "(local as any).state.count"
                ),
            ]
        )
    );
    assert_eq!(
        packet(&tsx(&configured(true), source, "RestDeep.tsx")),
        expected("RestDeep.tsx", vec![])
    );
    let source = "<script>import { defineComponent } from 'vue'; export default defineComponent({ props: { open: Boolean }, setup({ ...local }) { local.open = false; return null } })</script>";
    assert_eq!(
        packet(&configured(false).lint_sfc(source, "Rest.vue")),
        expected("Rest.vue", vec![])
    );
}

#[test]
fn array_prop_mutations_remain_checked_and_parent_owned_callbacks_are_clean() {
    let source = fixture!("ArrayMutation.ts.txt");
    assert_eq!(
        packet(&configured(false).lint_script(source, "Array.ts")),
        expected(
            "Array.ts",
            vec![finding(source, "props.log.push('entry')", "props.log")]
        )
    );
    assert_eq!(
        packet(&configured(true).lint_script(source, "Array.ts")),
        expected("Array.ts", vec![])
    );
    assert_eq!(
        packet(&configured(false).lint_script(fixture!("CallbackSink.ts.txt"), "Callback.ts")),
        expected("Callback.ts", vec![])
    );
}
