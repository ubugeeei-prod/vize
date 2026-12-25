use super::NoBareStringsInTemplate;
use crate::{linter::Linter, rule::RuleRegistry};
use vize_shared_lib::config::NoBareStringsInTemplateOptions;

fn configured(options: serde_json::Value) -> Linter {
    let options: NoBareStringsInTemplateOptions = serde_json::from_value(options).unwrap();
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(NoBareStringsInTemplate::with_options(&options)));
    Linter::with_registry(registry)
}

fn assert_warnings(linter: &Linter, cases: &[(&str, usize)]) {
    for (source, expected) in cases {
        let result = linter.lint_template(source, "App.vue");
        assert_eq!(
            result.warning_count, *expected,
            "{source}: {:?}",
            result.diagnostics
        );
    }
}

#[test]
fn authored_attributes_replace_the_upstream_defaults() {
    // eslint-plugin-vue's defaults without `img: ["alt"]`.
    let linter = configured(serde_json::json!({
        "attributes": {
            "/.+/": [
                "title",
                "aria-label",
                "aria-placeholder",
                "aria-roledescription",
                "aria-valuetext"
            ],
            "input": ["placeholder"]
        }
    }));
    assert_warnings(
        &linter,
        &[
            (r#"<img alt="Company logo">"#, 0),
            (r#"<input placeholder="Search">"#, 1),
            (r#"<button title="Close" aria-label="Close"></button>"#, 2),
            (r#"<textarea placeholder="Message"></textarea>"#, 0),
            ("<p>Translate me</p>", 1),
        ],
    );
}

#[test]
fn empty_attributes_check_no_static_attribute() {
    let linter = configured(serde_json::json!({ "attributes": {} }));
    assert_warnings(
        &linter,
        &[
            (r#"<img alt="Logo" title="Logo">"#, 0),
            (r#"<p v-text="'Save'"></p>"#, 1),
            ("<p>Save</p>", 1),
        ],
    );
}

#[test]
fn element_selectors_match_exact_names_and_regular_expressions() {
    let linter = configured(serde_json::json!({
        "attributes": {
            "/^app-/": ["label"],
            "/^UI/i": ["hint"],
            "/foo/y": ["caption"],
            "div": ["Title"]
        }
    }));
    assert_warnings(
        &linter,
        &[
            (r#"<app-field label="Name"></app-field>"#, 1),
            (r#"<field label="Name"></field>"#, 0),
            (r#"<ui-tooltip hint="Help"></ui-tooltip>"#, 1),
            // Attribute names compare exactly, like the upstream `Set` lookup.
            (r#"<div title="Close" Title="Close"></div>"#, 1),
            (r#"<span Title="Close"></span>"#, 0),
            // Upstream tests from `lastIndex` 0, so a sticky selector only
            // matches at the start of the element name.
            (r#"<foo-bar caption="Note"></foo-bar>"#, 1),
            (r#"<x-foo caption="Note"></x-foo>"#, 0),
        ],
    );
}

#[test]
fn kebab_case_elements_also_read_their_pascal_case_selector() {
    let linter = configured(serde_json::json!({
        "attributes": { "MyButton": ["label"] }
    }));
    assert_warnings(
        &linter,
        &[
            (r#"<MyButton label="Save" />"#, 1),
            (r#"<my-button label="Save" />"#, 1),
            (r#"<mybutton label="Save" />"#, 0),
            (r#"<myButton label="Save" />"#, 0),
        ],
    );
}

#[test]
fn authored_directives_replace_the_default_v_text() {
    let disabled = configured(serde_json::json!({ "directives": [] }));
    assert_warnings(
        &disabled,
        &[
            (r#"<p v-text="'Save'"></p>"#, 0),
            (r#"<img alt="Logo">"#, 1),
        ],
    );

    let custom = configured(serde_json::json!({
        "directives": ["v-html", "v-bind", "v-tooltip"]
    }));
    assert_warnings(
        &custom,
        &[
            (r#"<p v-text="'Save'"></p>"#, 0),
            (r#"<p v-html="'Save'"></p>"#, 1),
            (r#"<p v-tooltip="'Save'"></p>"#, 1),
            (r#"<p :title="'Save'"></p>"#, 1),
            (r#"<p v-bind:title="'Save'"></p>"#, 1),
            (r#"<p :title="label"></p>"#, 0),
            (r#"<p :title="'-'"></p>"#, 0),
            (r#"<p v-html="'Save'" v-tooltip="'Save'"></p>"#, 2),
        ],
    );
}

#[test]
fn listed_structural_directives_are_checked_like_any_other() {
    let cases: &[(&str, usize)] = &[
        (r#"<p v-if="'Save'"></p>"#, 1),
        (r#"<p v-if="ok"></p><p v-else-if="'Save'"></p>"#, 1),
        (r#"<p v-if="ok"></p><p v-else></p>"#, 0),
        (r#"<template v-if="'Save'"><p></p></template>"#, 1),
        (r#"<p v-if="'-'"></p>"#, 0),
        (r#"<p v-for="item in items"></p>"#, 0),
        (r#"<div v-pre><p v-if="'Save'"></p></div>"#, 0),
    ];
    let listed = configured(serde_json::json!({
        "directives": ["v-if", "v-else-if", "v-for"]
    }));
    assert_warnings(&listed, cases);
    for (source, expected) in cases {
        let sfc = vize_shared_lib::cstr!("<template>{source}</template>");
        let result = listed.lint_sfc(sfc.as_str(), "App.vue");
        assert_eq!(
            result.warning_count, *expected,
            "{sfc}: {:?}",
            result.diagnostics
        );
    }

    // The default `v-text` target leaves structural directives alone.
    assert_warnings(
        &configured(serde_json::json!({})),
        &[(r#"<p v-if="'Save'"></p>"#, 0)],
    );
}

#[test]
fn directive_entries_need_the_v_prefix() {
    let linter = configured(serde_json::json!({ "directives": ["text", "html"] }));
    assert_warnings(
        &linter,
        &[
            (r#"<p v-text="'Save'"></p>"#, 0),
            (r#"<p v-html="'Save'"></p>"#, 0),
        ],
    );
}

#[test]
fn omitted_targets_keep_the_default_behavior() {
    let linter = configured(serde_json::json!({ "allowlist": ["OK"] }));
    assert_warnings(
        &linter,
        &[
            (r#"<img alt="Logo">"#, 1),
            (r#"<div alt="Logo"></div>"#, 0),
            (r#"<input placeholder="Search">"#, 1),
            (r#"<div aria-valuetext="Half"></div>"#, 1),
            (r#"<p v-text="'Save'"></p>"#, 1),
            (r#"<p v-html="'Save'"></p>"#, 0),
            (r#"<img alt="OK">"#, 0),
        ],
    );
}
