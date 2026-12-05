//! Raw complete map/diagnostic Results from original historical fix inputs.

use serde_json::Value;

mod support;
use support::fix_history_map_diagnostics as fixtures;

const EXPECTED: &str =
    include_str!("fixtures/fix-history/map-diagnostic-capture-72293/first.stdout.json");
const CURRENT_DIAGNOSTIC: &str = include_str!(
    "fixtures/fix-history/props-default-type-diagnostic.disabled-props-14447.expected.json"
);
const CURRENT_COUNTER: &str =
    include_str!("fixtures/fix-history/counter-source-map.api-67ef0.expected.json");

#[test]
fn original_map_and_diagnostic_cases_keep_the_complete_measured_results() {
    let mut expected: Value = serde_json::from_str(EXPECTED).expect("valid immutable capture");
    support::vue_binding_kinds::advance_at(
        &mut expected,
        "/cases/0/compileResult/Ok/bindings/bindings",
        &["ref"],
    )
    .expect("advance archived Vue import bindings");
    let current_counter: Value =
        serde_json::from_str(CURRENT_COUNTER).expect("measured complete counter capture");
    assert_eq!(
        current_counter, expected["cases"][0],
        "only the reviewed Vue import binding may change; invocation and whole map remain exact"
    );
    expected["cases"][0] = current_counter;
    // #14447 honors the archived explicit False option: the ordinary JavaScript
    // default is accepted. The separate mode-free located validator stays exact.
    let current: Value = serde_json::from_str(CURRENT_DIAGNOSTIC).expect("measured successor");
    let mut previous_context = expected["cases"][1].clone();
    let mut current_context = current.clone();
    let previous_result = previous_context
        .as_object_mut()
        .unwrap()
        .remove("compileResult")
        .unwrap();
    let current_result = current_context
        .as_object_mut()
        .unwrap()
        .remove("compileResult")
        .unwrap();
    assert!(previous_result.get("Err").is_some());
    assert!(current_result.get("Ok").is_some());
    assert_eq!(
        previous_context, current_context,
        "original invocation and located diagnostic must remain exact"
    );
    expected["cases"][1] = current;
    let actual = fixtures::observe().expect("observe original public compiler routes");
    let cases = expected["cases"].as_array().expect("captured case array");
    assert_eq!(cases.len(), fixtures::CASE_IDS.len());
    for (case, id) in cases.iter().zip(fixtures::CASE_IDS) {
        assert_eq!(case["id"], *id, "missing or reordered case");
    }
    assert_eq!(
        actual, expected,
        "complete map/diagnostic Result or original options changed"
    );
}
