//! P3-4 native `v-model` reference cases and their L3 provenance.
//!
//! Each case is an authored template plus a scenario of user events and
//! reactive patches: IME composition, `.lazy`, `.trim`, `.number`, checkbox
//! booleans and arrays, radios, single/multiple/numeric selects, member paths
//! and controls recreated by `v-if`. Rust lowers every case and commits the
//! exact graph/value Dumps. The independent model reference computes the
//! expected observations and both mounted Vue runtimes must reproduce them.
//! `VIZE_UPDATE_MODEL_REFERENCE=1` regenerates all three files of each matrix.

#![allow(
    clippy::disallowed_macros,
    clippy::disallowed_methods,
    clippy::disallowed_types
)]

use serde_json::{Value, json};
use std::path::Path;
use vize_ir_l3::dump::Page as L3Page;
use vize_ir_l3::values_dump::Page as ValuesPage;
use vize_ir_l3::verify::verify;
use vize_shared_lib::Allocator;
use vize_shared_lib::dump::{Dump, Mode as DumpMode};

fn event(name: &str, selector: &str) -> Value {
    json!({ "event": name, "selector": selector })
}

fn with(mut step: Value, key: &str, value: Value) -> Value {
    step[key] = value;
    step
}

fn patch(key: &str, value: Value) -> Value {
    json!({ "patch": { key: value } })
}

fn cases() -> Vec<(&'static str, &'static str, Value, Vec<Value>)> {
    let input = |value: &str| with(event("input", "input"), "value", json!(value));
    vec![
        (
            "text-ime",
            r#"<section><input v-model="value"><p>{{ value }}</p></section>"#,
            json!({ "value": "initial" }),
            vec![
                input("typed"),
                event("compositionstart", "input"),
                input("にほん"),
                with(event("compositionend", "input"), "value", json!("日本")),
                patch("value", json!("external")),
                patch("value", Value::Null),
                event("change", "input"),
            ],
        ),
        (
            "text-lazy",
            r#"<section><input v-model.lazy="value"><p>{{ value }}</p></section>"#,
            json!({ "value": "initial" }),
            vec![
                input("pending"),
                with(event("change", "input"), "value", json!("committed")),
                patch("value", json!("external")),
            ],
        ),
        (
            "text-trim",
            r#"<section><input v-model.trim="value"><p>{{ '[' + value + ']' }}</p></section>"#,
            json!({ "value": "" }),
            vec![input("  hi  "), input(" hi"), event("change", "input")],
        ),
        (
            "text-trim-number",
            r#"<section><input v-model.trim.number="value"><p>{{ value }}</p></section>"#,
            json!({ "value": 0 }),
            vec![
                input(" 42 "),
                event("change", "input"),
                input("abc"),
                input("007"),
                input("-5"),
                patch("value", json!(12)),
            ],
        ),
        (
            "checkbox-array",
            r#"<section><input type="checkbox" value="b" v-model="values"><p>{{ values.length }}</p></section>"#,
            json!({ "values": ["a"] }),
            vec![
                with(event("change", "input"), "checked", json!(true)),
                with(event("change", "input"), "checked", json!(false)),
                patch("values", json!(["b"])),
                patch("values", json!(["x"])),
            ],
        ),
        (
            "checkbox-boolean",
            r#"<section><input type="checkbox" v-model="on"><p>{{ on ? 'yes' : 'no' }}</p></section>"#,
            json!({ "on": false }),
            vec![
                with(event("change", "input"), "checked", json!(true)),
                with(event("change", "input"), "checked", json!(false)),
                patch("on", json!(true)),
            ],
        ),
        (
            "radio-pair",
            r#"<section><input type="radio" value="x" v-model="pick"><input type="radio" value="y" v-model="pick"><p>{{ pick }}</p></section>"#,
            json!({ "pick": "x" }),
            vec![
                with(event("change", "input[value=y]"), "checked", json!(true)),
                patch("pick", json!("x")),
                patch("pick", json!("none")),
                with(event("change", "input[value=x]"), "checked", json!(true)),
            ],
        ),
        (
            "select-single",
            r#"<section><select v-model="choice"><option value="a">A</option><option value="b">B</option></select><p>{{ choice }}</p></section>"#,
            json!({ "choice": "a" }),
            vec![
                with(event("change", "select"), "value", json!("b")),
                patch("choice", json!("a")),
                patch("choice", json!("zzz")),
                patch("choice", json!("b")),
            ],
        ),
        (
            "select-multiple",
            r#"<section><select multiple v-model="picks"><option value="a">A</option><option value="b">B</option><option value="c">C</option></select><p>{{ picks.length }}</p></section>"#,
            json!({ "picks": ["a"] }),
            vec![
                with(
                    event("change", "select"),
                    "selectedValues",
                    json!(["a", "c"]),
                ),
                patch("picks", json!(["b"])),
                with(event("change", "select"), "selectedValues", json!([])),
            ],
        ),
        (
            "select-number",
            r#"<section><select v-model.number="n"><option value="1">One</option><option value="2">Two</option></select><p>{{ n + 1 }}</p></section>"#,
            json!({ "n": 1 }),
            vec![
                with(event("change", "select"), "value", json!("2")),
                patch("n", json!(1)),
            ],
        ),
        (
            "member-path",
            r#"<section><input v-model="form.value"><p>{{ form.value }}</p></section>"#,
            json!({ "form": { "value": "x" } }),
            vec![input("y"), patch("form", json!({ "value": "z" }))],
        ),
        (
            "recreated-control",
            r#"<section><input v-if="show" v-model="value"><p>{{ value }}</p></section>"#,
            json!({ "show": true, "value": "a" }),
            vec![
                input("typed"),
                patch("show", json!(false)),
                patch("value", json!("b")),
                patch("show", json!(true)),
            ],
        ),
    ]
}

fn lowered(source: &str) -> (String, String) {
    let allocator = Allocator::default();
    let (tree, errors) = vize_ir_l1::markup::parse(&allocator, source);
    assert!(errors.is_empty(), "{errors:?}");
    let s2 = vize_ir_l1_to_l2::lower(&allocator, &tree, &errors);
    assert!(s2.diagnostics.is_empty(), "{:?}", s2.diagnostics);
    let lowered = vize_ir_l2_to_l3::lower(&allocator, &s2.artifact.root);
    assert_eq!(verify(&lowered.l3ir), [], "{source}");
    (
        L3Page::of(&lowered.l3ir)
            .print_to_string(DumpMode::Full)
            .to_string(),
        ValuesPage::of(&lowered.l3ir)
            .print_to_string(DumpMode::Full)
            .to_string(),
    )
}

fn check_lines(path: &Path, lines: &[Value]) {
    let actual: String = lines.iter().map(|line| format!("{line}\n")).collect();
    check_text(path, &actual);
}

/// The committed observations the independent reference computes for `stem`.
fn check_behavior(fixtures: &Path, stem: &str) {
    let actual = davinci_test_support::l3_reference::matrix::behavior_of(fixtures, stem).unwrap();
    check_text(&fixtures.join(format!("{stem}.behavior.jsonl")), &actual);
}

fn check_text(path: &Path, actual: &str) {
    if std::env::var("VIZE_UPDATE_MODEL_REFERENCE").as_deref() == Ok("1") {
        std::fs::write(path, actual).unwrap();
    }
    assert_eq!(
        actual,
        std::fs::read_to_string(path).unwrap(),
        "{}",
        path.display()
    );
}

type Case = (&'static str, String, Value, Vec<Value>);

/// Keyed interactions: model controls inside keyed and positional loops. The
/// same scripts reorder rows while an IME composition is in flight, so element
/// identity (not position) decides which item a commit reaches.
fn loop_cases() -> Vec<Case> {
    let text = |key: &str| {
        format!(
            r#"<main><div v-for="item in items"{key}><input v-model="item.text" :data-id="item.id"><span>{{{{ item.text }}}}</span></div><p>{{{{ items.length }}}}</p></main>"#
        )
    };
    let check = |key: &str| {
        format!(
            r#"<main><div v-for="item in items"{key}><input type="checkbox" v-model="item.done" :data-id="item.id"><span>{{{{ item.done ? 'done' : 'todo' }}}}</span></div></main>"#
        )
    };
    let rows = |pairs: &[(&str, &str)]| {
        json!(
            pairs
                .iter()
                .map(|(id, text)| json!({ "id": id, "text": text }))
                .collect::<Vec<_>>()
        )
    };
    let done = |pairs: &[(&str, bool)]| {
        json!(
            pairs
                .iter()
                .map(|(id, done)| json!({ "id": id, "done": done }))
                .collect::<Vec<_>>()
        )
    };
    let at = |name: &str, id: &str| event(name, &format!("input[data-id={id}]"));
    let ime = |commit_target: &str| {
        vec![
            with(at("input", "b"), "value", json!("B1")),
            patch("items", rows(&[("b", "B1"), ("a", "A")])),
            at("compositionstart", "a"),
            with(at("input", "a"), "value", json!("\u{3042}")),
            patch("items", rows(&[("a", "A"), ("b", "B1")])),
            with(
                at("compositionend", commit_target),
                "value",
                json!("\u{4e9c}"),
            ),
            patch("items", rows(&[("a", "A"), ("c", "C")])),
            with(at("input", "c"), "value", json!("C1")),
        ]
    };
    let toggles = vec![
        with(at("change", "b"), "checked", json!(true)),
        patch("items", done(&[("b", true), ("a", false)])),
        with(at("change", "a"), "checked", json!(true)),
        patch("items", done(&[("a", true), ("c", false)])),
    ];
    let keyed = r#" :key="item.id""#;
    let pair = json!({ "items": rows(&[("a", "A"), ("b", "B")]) });
    let unchecked = json!({ "items": done(&[("a", false), ("b", false)]) });
    vec![
        ("keyed-text-ime", text(keyed), pair.clone(), ime("a")),
        ("positional-text-ime", text(""), pair, ime("b")),
        (
            "keyed-checkbox",
            check(keyed),
            unchecked.clone(),
            toggles.clone(),
        ),
        ("positional-checkbox", check(""), unchecked, toggles),
    ]
}

fn emit(stem: &str, cases: Vec<Case>) {
    let mut rows = Vec::new();
    let mut graphs = Vec::new();
    for (name, template, context, steps) in cases {
        let (graph, values) = lowered(&template);
        rows.push(json!({
            "name": name,
            "template": template,
            "scenario": { "context": context, "steps": steps },
        }));
        graphs.push(json!({ "name": name, "graph": graph, "values": values }));
    }
    let fixtures = davinci_test_support::l3_reference::fixtures();
    check_lines(&fixtures.join(format!("{stem}.cases.jsonl")), &rows);
    check_lines(&fixtures.join(format!("{stem}.lowered.jsonl")), &graphs);
    check_behavior(&fixtures, stem);
}

#[test]
fn model_reference_cases_are_rust_lowered() {
    let cases = cases()
        .into_iter()
        .map(|(name, template, context, steps)| (name, template.to_string(), context, steps))
        .collect();
    emit("model-reference", cases);
}

#[test]
fn keyed_model_reference_cases_are_rust_lowered() {
    emit("model-loop-reference", loop_cases());
}
