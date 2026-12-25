//! TS-40 baseline for Canon and the editor projection.
//!
//! The Maestro lane's template document is the checker virtual TypeScript.
//! Canon and the content mapper keep their own producers. This is not evidence
//! that L2 owns the projection.

#![expect(
    clippy::expect_used,
    clippy::indexing_slicing,
    clippy::panic,
    clippy::string_slice,
    reason = "tests assert by panicking"
)]

mod davinci_ts40_projection_support;

use davinci_ts40_projection_support::{Drift, capture_fixture, load_matrix, verify_exact};
use vize_shared_lib::{String, cstr};

#[test]
#[expect(
    clippy::disallowed_macros,
    reason = "`insta` expands to `std::format!`; see CONTRIBUTING.md, \"Snapshot assertions in test targets\""
)]
fn current_projection_matrix_is_exact_and_non_empty() {
    let matrix = load_matrix();
    assert!(
        !matrix.fixtures.is_empty(),
        "TS-40 matrix must not be vacuous"
    );

    let mut failures = Vec::new();
    for fixture in &matrix.fixtures {
        let record = capture_fixture(fixture);
        record.assert_non_empty(fixture);
        let feature = if fixture.legacy_vue2 {
            if cfg!(feature = "legacy") {
                "mixed-vue2__legacy-generators-enabled"
            } else {
                "mixed-vue2__legacy-generators-disabled"
            }
        } else {
            "default"
        };
        let snapshot = cstr!("davinci_ts40__{}__{feature}", fixture.id);
        if std::panic::catch_unwind(|| {
            insta::assert_snapshot!(snapshot.as_str(), record.render());
        })
        .is_err()
        {
            failures.push(fixture.id.as_str());
        }
    }
    assert!(failures.is_empty(), "TS-40 snapshot failures: {failures:?}");
}

#[test]
fn mapping_drift_fails_closed() {
    let matrix = load_matrix();
    let fixture = matrix
        .fixtures
        .iter()
        .find(|fixture| fixture.id == "parent-local-import")
        .expect("real local-import mapping fixture");
    let baseline = capture_fixture(fixture);
    assert!(baseline.canon.mapping_count > 0);
    assert!(baseline.canon.import_rewrite_count > 0);
    let mut drifted = baseline.clone();
    corrupt(&mut drifted.canon.mappings_sha256);
    assert_eq!(verify_exact(&baseline, &drifted), Err(Drift::Mapping));
}

#[test]
fn diagnostic_drift_fails_closed() {
    let matrix = load_matrix();
    let fixture = matrix
        .fixtures
        .iter()
        .find(|fixture| fixture.id == "parse-recovery")
        .expect("real recovery diagnostic fixture");
    let baseline = capture_fixture(fixture);
    assert!(baseline.content_mapper.diagnostic_count > 0);
    let mut drifted = baseline.clone();
    corrupt(&mut drifted.content_mapper.diagnostics_sha256);
    assert_eq!(verify_exact(&baseline, &drifted), Err(Drift::Diagnostic));
}

fn corrupt(hash: &mut String) {
    let replacement = if hash.starts_with('a') { "b" } else { "a" };
    hash.replace_range(..1, replacement);
}
