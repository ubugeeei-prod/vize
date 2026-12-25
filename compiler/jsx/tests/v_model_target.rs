//! `v-model` write-back target validation (#3420).
//!
//! `v-model` compiles to `$event => (target = $event)`, so its target has to be
//! a place expression. Before this was checked, a non-assignable target such as
//! `v-model={{a:1}}` lowered anyway and emitted
//! `$event => ($event => ($event => (({a:1}) = $event)))` — a module that does
//! not parse. `@vue/babel-plugin-jsx` rejects the same inputs, so diagnosing
//! here is both the correct behavior and the compatible one.
#![expect(
    clippy::disallowed_types,
    clippy::disallowed_methods,
    reason = "fixtures use std strings"
)]

#[expect(dead_code, reason = "shared test helpers; each binary uses a subset")]
mod common;

use vize_compiler_jsx::{JsxLang, VdomCompileOptions, compile_to_vdom, lower_source};
use vize_shared_lib::Allocator;

fn errors(source: &str) -> Vec<String> {
    let bump = Allocator::new();
    let out = lower_source(&bump, bump.as_oxc(), source, JsxLang::Jsx);
    out.diagnostics
        .iter()
        .filter(|diagnostic| diagnostic.is_error())
        .map(|diagnostic| diagnostic.message.as_str().to_string())
        .collect()
}

fn render_code(source: &str) -> String {
    let bump = Allocator::new();
    let out = compile_to_vdom(&bump, source, JsxLang::Jsx, VdomCompileOptions::default());
    out.components
        .into_iter()
        .map(|component| component.code.as_str().to_string())
        .collect::<Vec<_>>()
        .join("\n")
}

#[test]
fn object_literal_target_is_rejected() {
    assert_eq!(
        errors("const A = () => <input v-model={{a:1}}/>;"),
        vec![
            "v-model target `{a:1}` cannot be assigned to; \
             v-model needs a variable or property reference."
                .to_string()
        ]
    );
    // The attribute contributes no prop, so none of the previously-emitted
    // invalid assignment code reaches the output.
    assert_eq!(
        render_code("const A = () => <input v-model={{a:1}}/>;"),
        "export function render(_ctx, _cache) {\n  return (_openBlock(), _createElementBlock(\"input\"))\n}"
    );
}

#[test]
fn call_and_literal_targets_are_rejected() {
    assert_eq!(
        errors("const A = () => <input v-model={get()}/>;"),
        vec![
            "v-model target `get()` cannot be assigned to; \
             v-model needs a variable or property reference."
                .to_string()
        ]
    );
    assert_eq!(
        errors("const A = () => <input v-model={\"str\"}/>;"),
        vec![
            "v-model target `\"str\"` cannot be assigned to; \
             v-model needs a variable or property reference."
                .to_string()
        ]
    );
}

#[test]
fn array_form_validates_only_the_first_element() {
    // `['trim']` is the modifiers list, not an assignment target, so the array
    // form must not be rejected for it.
    assert_eq!(
        errors("const A = () => <input v-model={[val, ['trim']]}/>;"),
        Vec::<String>::new()
    );
    // …but a non-assignable *first* element still is.
    assert_eq!(
        errors("const A = () => <input v-model={[{a:1}, ['trim']]}/>;"),
        vec![
            "v-model target `{a:1}` cannot be assigned to; \
             v-model needs a variable or property reference."
                .to_string()
        ]
    );
}

#[test]
fn assignable_targets_are_accepted() {
    // Identifiers, member access of both forms, and the type-only wrappers
    // TSX allows must all still lower cleanly.
    for source in [
        "const A = () => <input v-model={val}/>;",
        "const A = () => <input v-model={state.val}/>;",
        "const A = () => <input v-model={state[key]}/>;",
        "const A = () => <input v-model={(val)}/>;",
        "const A = () => <B v-model={[val, 'arg', ['trim']]}/>;",
        "const A = () => <input v-model_lazy={val}/>;",
    ] {
        assert_eq!(errors(source), Vec::<String>::new(), "source: {source}");
    }
}

/// `state?.val = $event` is not valid JavaScript, so an optional chain is no
/// write-back target. `@vue/babel-plugin-jsx` and Vue's template compiler both
/// emit that assignment, a module that does not parse; Vize's template compiler
/// rejects `v-model="state?.val"`, and the JSX lowering rejects it the same way
/// instead of failing later in the backend.
#[test]
fn optional_chain_targets_are_rejected() {
    let message = |target: &str| {
        format!(
            "v-model target `{target}` is an optional chain, which cannot be assigned to; \
             v-model needs a variable or property reference."
        )
    };
    for (source, target) in [
        (
            "const A = () => <input v-model={state?.val}/>;",
            "state?.val",
        ),
        ("const A = () => <input v-model={a?.b.c}/>;", "a?.b.c"),
        (
            "const A = () => <input v-model={state?.[key]}/>;",
            "state?.[key]",
        ),
        (
            "const A = () => <input v-model={(state?.val)}/>;",
            "(state?.val)",
        ),
        (
            "const A = () => <input v-model_trim={state?.val}/>;",
            "state?.val",
        ),
        (
            "const A = () => <B v-model={[state?.val, 'arg']}/>;",
            "state?.val",
        ),
    ] {
        assert_eq!(errors(source), vec![message(target)], "source: {source}");
    }
    assert_eq!(
        errors("const A = () => <B v-models={[[state?.val, 'a']]}/>;"),
        vec![
            "v-models target `state?.val` cannot be assigned to; v-model needs \
             a variable or property reference."
                .to_string()
        ]
    );
    // The attribute is dropped, so the component still renders and no invalid
    // assignment reaches the output.
    assert_eq!(
        render_code("const A = () => <input v-model={state?.val}/>;"),
        "export function render(_ctx, _cache) {\n  return (_openBlock(), _createElementBlock(\"input\"))\n}"
    );
}

/// The full public entry reports the targeted diagnostic for every target and
/// compat mode instead of a backend error with no render code. Babel compat
/// has no Vapor output, so it is checked on the VDOM targets.
#[test]
fn optional_chain_target_reaches_compile_jsx_as_one_diagnostic() {
    use vize_compiler_jsx::{JsxCompatMode, JsxCompileConfig, JsxOutputMode, compile_jsx};
    let source = "const A = () => <input v-model={state?.val}/>;";
    for compat in [JsxCompatMode::Native, JsxCompatMode::Babel] {
        for (default_mode, ssr) in [
            (JsxOutputMode::Vdom, false),
            (JsxOutputMode::Vapor, false),
            (JsxOutputMode::Vdom, true),
            (JsxOutputMode::Vapor, true),
        ] {
            if compat == JsxCompatMode::Babel && default_mode == JsxOutputMode::Vapor {
                continue;
            }
            let config = JsxCompileConfig {
                default_mode,
                compat,
                ssr,
                ..Default::default()
            };
            let bump = Allocator::new();
            let output = compile_jsx(&bump, source, JsxLang::Tsx, &config);
            let errors: Vec<&str> = output
                .diagnostics
                .iter()
                .filter(|diagnostic| diagnostic.is_error())
                .map(|diagnostic| diagnostic.message.as_str())
                .collect();
            assert_eq!(
                errors,
                vec![
                    "v-model target `state?.val` is an optional chain, which cannot be \
                     assigned to; v-model needs a variable or property reference."
                ],
                "{compat:?} {default_mode:?} ssr={ssr}"
            );
        }
    }
}

#[test]
fn missing_expression_keeps_its_own_diagnostic() {
    // `v-model` with no value at all is a different defect, already reported by
    // the core transform; the new check must not shadow or duplicate it.
    let bump = Allocator::new();
    let out = compile_to_vdom(
        &bump,
        "const A = () => <input v-model/>;",
        JsxLang::Jsx,
        VdomCompileOptions::default(),
    );
    let messages: Vec<String> = out
        .diagnostics
        .iter()
        .map(|diagnostic| diagnostic.message.as_str().to_string())
        .collect();
    assert_eq!(messages, vec!["v-model is missing expression.".to_string()]);
}
