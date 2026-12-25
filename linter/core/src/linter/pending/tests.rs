use super::PendingLintResult;
use crate::linter::LintResult;
use vize_linter_rule::diagnostic::{DiagnosticBatch, LintDiagnostic, Severity};
use vize_shared_lib::cstr;

fn empty(filename: &str) -> PendingLintResult {
    LintResult {
        filename: filename.into(),
        diagnostics: Vec::new(),
        error_count: 0,
        warning_count: 0,
    }
    .into()
}

fn operational(filename: &str, at: u32) -> PendingLintResult {
    PendingLintResult {
        filename: filename.into(),
        diagnostics: DiagnosticBatch::from_emissions(
            vec![LintDiagnostic::error("parser/jsx", "same", at, at)],
            &[0],
        ),
        error_count: 1,
        warning_count: 0,
    }
}

#[test]
fn merge_preserves_the_historical_empty_result_owner() {
    let left_empty = PendingLintResult::merge(empty("left"), operational("right", 4));
    assert_eq!(left_empty.filename.as_str(), "right");
    assert_eq!((left_empty.error_count, left_empty.warning_count), (1, 0));
    let right_empty = PendingLintResult::merge(operational("left", 4), empty("right"));
    assert_eq!(right_empty.filename.as_str(), "left");
    assert_eq!((right_empty.error_count, right_empty.warning_count), (1, 0));
}

#[test]
fn merge_sort_clone_and_suppression_keep_equal_payload_origin() {
    let mut ordinary = empty("ordinary");
    ordinary.append_rules(LintResult {
        filename: "ignored-child-name".into(),
        diagnostics: vec![LintDiagnostic::error("parser/jsx", "same", 0, 0)],
        error_count: 1,
        warning_count: 0,
    });
    let merged = PendingLintResult::merge(operational("owner", 0), ordinary);
    assert_eq!(merged.filename.as_str(), "owner");
    assert_eq!((merged.error_count, merged.warning_count), (2, 0));
    let mut copy = merged.clone();
    copy.diagnostics.retain_rules(|_| false);
    copy.recount();
    copy.diagnostics
        .map_rules(|row| row.severity = Severity::Warning);
    copy.recount();
    assert_eq!((copy.error_count, copy.warning_count), (1, 0));
    assert_eq!(copy.diagnostics.len(), 1);
    assert_eq!(merged.diagnostics.len(), 2);
}

#[test]
fn ordinary_append_retains_partial_findings_before_returning_the_same_error() {
    let mut result = operational("owner", 20);
    let returned: Result<(), &str> = result.append_rules_with(|scratch| {
        assert_eq!(scratch.filename.as_str(), "owner");
        scratch
            .diagnostics
            .push(LintDiagnostic::warn("type/ordinary", "partial", 3, 4));
        scratch.warning_count += 1;
        Err("original query failure")
    });
    assert_eq!(returned, Err("original query failure"));
    assert_eq!((result.error_count, result.warning_count), (1, 1));
    assert_eq!(
        result
            .diagnostics
            .iter()
            .map(|row| row.start)
            .collect::<Vec<_>>(),
        vec![20, 3]
    );
    result.diagnostics.retain_rules(|_| false);
    result.recount();
    assert_eq!((result.error_count, result.warning_count), (1, 0));
}

#[test]
fn plain_producer_reuses_existing_rows_counts_and_vector_capacity() {
    let mut diagnostics = Vec::with_capacity(16);
    diagnostics.push(LintDiagnostic::error("rule/existing", "existing", 20, 21));
    let capacity = diagnostics.capacity();
    let mut result: PendingLintResult = LintResult {
        filename: "owner.vue".into(),
        diagnostics,
        error_count: 1,
        warning_count: 0,
    }
    .into();
    let mut calls = 0;
    let returned: Result<(), &str> = result.append_rules_with(|ordinary| {
        calls += 1;
        assert_eq!(ordinary.filename.as_str(), "owner.vue");
        assert_eq!(ordinary.diagnostics.capacity(), capacity);
        assert_eq!(ordinary.diagnostics.len(), 1);
        assert_eq!((ordinary.error_count, ordinary.warning_count), (1, 0));
        for row in &mut ordinary.diagnostics {
            row.severity = Severity::Warning;
        }
        ordinary.error_count = 1;
        ordinary.warning_count = 1;
        ordinary
            .diagnostics
            .push(LintDiagnostic::error("rule/new", "partial", 3, 4));
        Err("original plain failure")
    });
    assert_eq!(returned, Err("original plain failure"));
    assert_eq!(calls, 1);
    assert_eq!(result.filename.as_str(), "owner.vue");
    assert_eq!((result.error_count, result.warning_count), (1, 1));
    let retained_capacity = match &result.diagnostics {
        DiagnosticBatch::Plain(rows) => Some(rows.capacity()),
        DiagnosticBatch::Tagged(_) => None,
    };
    assert_eq!(retained_capacity, Some(capacity));
    assert_eq!(
        result
            .diagnostics
            .iter()
            .map(|row| (row.start, row.severity))
            .collect::<Vec<_>>(),
        vec![(20, Severity::Warning), (3, Severity::Error)]
    );
}

#[test]
fn pending_debug_and_public_projection_keep_the_original_packet_shape() {
    let pending = operational("owner.vue", 7);
    let public = pending.clone().into_public();
    assert_eq!(cstr!("{pending:?}"), cstr!("{public:?}"));
    assert_eq!(cstr!("{pending:#?}"), cstr!("{public:#?}"));
    assert_eq!(public.filename.as_str(), "owner.vue");
    assert_eq!((public.error_count, public.warning_count), (1, 0));
    assert_eq!(public.diagnostics.len(), 1);
}
