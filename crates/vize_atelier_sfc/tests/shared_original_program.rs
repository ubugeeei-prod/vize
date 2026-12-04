//! Immutable predecessor packets cover source, grammar recovery and prepared scripts.
#[path = "support/shared_original_program.rs"]
mod public;

#[test]
fn original_program_sharing_preserves_all_complete_public_results() {
    let expected: serde_json::Value = serde_json::from_str(include_str!(
        "fixtures/shared-original-program/before-reuse.expected.json.txt"
    ))
    .expect("frozen predecessor packets");
    let cases: serde_json::Value = serde_json::from_str(include_str!(
        "fixtures/shared-original-program/cases.json.txt"
    ))
    .expect("original authored sources and options");
    assert_eq!(expected["caseSpec"], cases);
    let rows = expected["rows"].as_array().unwrap();
    assert_eq!(rows.len(), 96);
    let mut actual = Vec::new();
    for case in cases["cases"].as_array().unwrap() {
        for target in cases["targets"].as_array().unwrap() {
            for source_map in cases["sourceMaps"].as_array().unwrap() {
                actual.push(public::capture(
                    case,
                    cases["filename"].as_str().unwrap(),
                    target.as_str().unwrap(),
                    source_map.as_bool().unwrap(),
                ));
            }
        }
    }
    assert_eq!(
        actual, *rows,
        "complete code/css/maps/errors/warnings/bindings/artifacts/dependencies or original public options changed"
    );
    assert_eq!(
        rows.iter()
            .filter(|row| row["result"]["Ok"]["errors"]
                .as_array()
                .is_some_and(|errors| !errors.is_empty()))
            .count(),
        4
    );
}
