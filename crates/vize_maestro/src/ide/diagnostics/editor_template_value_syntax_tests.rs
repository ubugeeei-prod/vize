//! A template value the compiler rejects reaches the editor once: as the
//! linter's `parser/template` or `vue/valid-v-for` diagnostic, never again
//! from the type checker.
#![expect(
    clippy::expect_used,
    clippy::indexing_slicing,
    clippy::disallowed_methods,
    reason = "tests assert by panicking; tower-lsp diagnostic codes are std strings"
)]

use super::DiagnosticService;
use super::editor_pinned_case_fixture::{open_case, read};
use serde_json::{Value, json};
use tower_lsp::lsp_types::NumberOrString;

const CASE: &str = "template-value-syntax-once";

/// The type checker adds nothing for the rejected values: the pinned packet
/// is the script's own TS2322.
#[test]
fn the_type_checker_adds_no_template_value_diagnostic() {
    let case: Value = serde_json::from_str(&read(CASE, "case.json")).expect("case");
    let mut options = case["initializationOptions"].clone();
    options["ecosystem"] = json!(false);
    let Some((_dir, state, uri)) = open_case(CASE, &options) else {
        return;
    };
    let diagnostics = crate::runtime::block_on(DiagnosticService::collect_async(&state, &uri));
    assert_eq!(
        serde_json::to_value(diagnostics).expect("json"),
        case["initialDiagnostics"]
    );
}

/// With the linter on, each rejected value has exactly its lint diagnostic.
#[test]
fn an_unfinished_template_value_is_reported_once() {
    let Some((_dir, state, uri)) = open_case(
        CASE,
        &json!({
            "lint": true,
            "ecosystem": false,
            "typecheck": true
        }),
    ) else {
        return;
    };
    let diagnostics = crate::runtime::block_on(DiagnosticService::collect_async(&state, &uri));
    let reported = diagnostics
        .iter()
        .map(|diagnostic| {
            (
                diagnostic.source.as_deref(),
                diagnostic.code.clone(),
                // Lint messages carry their help text after the first line.
                diagnostic.message.lines().next().unwrap_or_default(),
                (
                    diagnostic.range.start.line,
                    diagnostic.range.start.character,
                    diagnostic.range.end.line,
                    diagnostic.range.end.character,
                ),
            )
        })
        .collect::<Vec<_>>();
    assert_eq!(
        reported,
        [
            (
                Some("vize/lint"),
                Some(NumberOrString::String("parser/template".to_string())),
                "Error parsing JavaScript expression.",
                (5, 8, 5, 15),
            ),
            (
                Some("vize/lint"),
                Some(NumberOrString::String("vue/valid-v-for".to_string())),
                "v-for has invalid syntax: expected 'item in items' or '(item, index) in items'",
                (7, 5, 7, 20),
            ),
            (
                Some("vize/types"),
                Some(NumberOrString::Number(2322)),
                "Type 'string' is not assignable to type 'number'.",
                (2, 6, 2, 11),
            ),
        ],
        "{diagnostics:#?}"
    );
}
