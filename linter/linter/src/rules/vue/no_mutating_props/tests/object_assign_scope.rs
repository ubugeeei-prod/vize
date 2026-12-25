use super::{NoMutatingProps, NoMutatingPropsOptions, lint_sfc_with_rule};
use serde_json::json;
use vize_shared_lib::cstr;

const RULE: &str = "vue/no-mutating-props";
const HELP: &str = "Use a local ref or emit an event instead of mutating props directly";

macro_rules! fixture {
    ($name:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/linter/shadowed-object-assign/",
            $name
        ))
    };
}

fn assert_packet(source: &str, shallow_only: bool, operations: &[(&str, &str)]) {
    let result = lint_sfc_with_rule(
        source,
        NoMutatingProps::new(NoMutatingPropsOptions { shallow_only }),
    );
    let diagnostics: Vec<_> = result.diagnostics.iter().map(|d| json!({
        "rule":d.rule_name,"severity":d.severity,"message":d.message.as_str(),
        "start":d.start,"end":d.end,"help":d.help.as_deref(),"fix":d.fix.as_ref(),
        "labels":d.labels.iter().map(|l|json!({"message":l.message.as_str(),"start":l.start,"end":l.end})).collect::<Vec<_>>(),
    })).collect();
    let expected: Vec<_> = operations
        .iter()
        .map(|(operation, target)| {
            let start = source.find(operation).expect("authored mutation");
            json!({"rule":RULE,"severity":"error",
            "message":cstr!("Unexpected mutation of prop '{target}' in <script setup>").as_str(),
            "start":start,"end":start+operation.len(),"help":HELP,"fix":null,"labels":[]})
        })
        .collect();
    assert_eq!(
        json!({"filename":result.filename.as_str(),"errors":result.error_count,"warnings":result.warning_count,"diagnostics":diagnostics}),
        json!({"filename":"Probe.vue","errors":expected.len(),"warnings":0,"diagnostics":expected})
    );
}

#[test]
fn local_object_methods_in_macro_and_ordinary_setup_are_not_builtin_assign() {
    for source in [fixture!("Macro.vue.txt"), fixture!("Options.vue.txt")] {
        assert_packet(source, false, &[]);
    }
}

#[test]
fn imported_object_methods_are_not_builtin_assign() {
    assert_packet(fixture!("Imported.vue.txt"), false, &[]);
}

#[test]
fn shadowed_function_parameters_do_not_hide_real_global_or_array_mutations() {
    assert_packet(
        fixture!("Scoped.vue.txt"),
        false,
        &[
            ("Object.assign(props, { open: false })", "props"),
            (
                "Object[\"assign\"](props.state, { ready: false })",
                "props.state",
            ),
            ("props.state.ready = false", "props.state.ready"),
            ("props.items.push('entry')", "props.items"),
        ],
    );
}

#[test]
fn shallow_policy_still_reports_the_real_global_object_replacement() {
    assert_packet(
        fixture!("Scoped.vue.txt"),
        true,
        &[("Object.assign(props, { open: false })", "props")],
    );
}

#[test]
fn erased_type_declarations_do_not_hide_real_global_assignments() {
    for source in [fixture!("Erased.vue.txt"), fixture!("Ambient.vue.txt")] {
        assert_packet(
            source,
            false,
            &[("Object.assign(props, { open: false })", "props")],
        );
    }
}
