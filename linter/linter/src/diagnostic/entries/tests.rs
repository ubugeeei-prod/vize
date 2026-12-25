use super::DiagnosticBatch;
use crate::diagnostic::{LintDiagnostic, Severity};
use vize_shared_lib::cstr;

fn diagnostic(message: &str, at: u32) -> LintDiagnostic {
    LintDiagnostic::error("parser/jsx", message, at, at)
}

#[test]
fn identical_payloads_keep_only_the_explicit_operational_emission() {
    let same = diagnostic("indistinguishable payload", 0);
    let mut batch = DiagnosticBatch::from_emissions(vec![same.clone(), same.clone()], &[1]);
    let mut suppression_calls = 0;
    batch.retain_rules(|_| {
        suppression_calls += 1;
        false
    });
    assert_eq!(suppression_calls, 1);
    assert_eq!(batch.len(), 1);
    let mut severity_calls = 0;
    batch.map_rules(|row| {
        severity_calls += 1;
        row.severity = Severity::Warning;
    });
    assert_eq!(severity_calls, 0);
    assert_eq!(cstr!("{batch:?}"), cstr!("{:?}", vec![same]));
}

#[test]
fn ordinary_batches_keep_the_plain_representation_and_all_rule_policy() {
    let mut batch = DiagnosticBatch::from_emissions(vec![diagnostic("ordinary", 4)], &[]);
    assert!(matches!(&batch, DiagnosticBatch::Plain(_)));
    batch.map_rules(|row| row.severity = Severity::Warning);
    assert_eq!(
        batch.iter().next().map(|row| row.severity),
        Some(Severity::Warning)
    );
    let mut calls = 0;
    batch.retain_rules(|_| {
        calls += 1;
        false
    });
    assert_eq!(calls, 1);
    assert!(batch.is_empty());
}

#[test]
fn callback_permutation_moves_origin_with_its_original_emission() {
    let mut batch = DiagnosticBatch::from_emissions(
        vec![
            diagnostic("operational-last", 0),
            diagnostic("rule-first", 0),
            diagnostic("rule-second", 0),
        ],
        &[0],
    );
    batch.sort_by_emission_key(|ordinal| match ordinal {
        0 => 2,
        1 => 0,
        _ => 1,
    });
    assert_eq!(
        batch
            .iter()
            .map(|row| row.message.as_str())
            .collect::<Vec<_>>(),
        vec!["rule-first", "rule-second", "operational-last"]
    );
    batch.retain_rules(|_| false);
    assert_eq!(
        batch
            .iter()
            .map(|row| row.message.as_str())
            .collect::<Vec<_>>(),
        vec!["operational-last"]
    );
}

#[test]
fn clone_sort_and_structural_mapping_never_reclassify_the_payload() {
    let batch = DiagnosticBatch::from_emissions(
        vec![
            diagnostic("same", 30),
            diagnostic("same", 20),
            diagnostic("same", 10),
        ],
        &[1],
    );
    let mut copy = batch.clone();
    copy.sort_unstable_by_key(|row| (row.start, row.end));
    copy.map_payloads(|row| {
        row.start += 2;
        row.end += 2;
    });
    copy.retain_rules(|row| row.start < 30);
    copy.sort_by_key(|row| (row.start, row.end));
    copy.retain_rules(|_| false);
    assert_eq!(
        copy.iter().next().map(|row| (row.start, row.end)),
        Some((22, 22))
    );
    assert_eq!(copy.len(), 1);
    assert_eq!(
        batch.iter().map(|row| row.start).collect::<Vec<_>>(),
        vec![30, 20, 10]
    );
}

#[test]
fn every_append_pair_preserves_origin_even_for_identical_reports() {
    for left_operational in [false, true] {
        for right_operational in [false, true] {
            let same = diagnostic("same", 0);
            let mut left = DiagnosticBatch::from_emissions(
                vec![same.clone()],
                if left_operational { &[0] } else { &[] },
            );
            let right = DiagnosticBatch::from_emissions(
                vec![same],
                if right_operational { &[0] } else { &[] },
            );
            left.append(right);
            assert_eq!(left.len(), 2);
            let mut calls = 0;
            left.retain_rules(|_| {
                calls += 1;
                false
            });
            let operational = usize::from(left_operational) + usize::from(right_operational);
            assert_eq!(left.len(), operational);
            assert_eq!(calls, 2 - operational);
        }
    }
}

#[test]
fn appending_public_reports_never_grants_them_operational_origin() {
    let same = diagnostic("same", 0);
    let mut batch = DiagnosticBatch::from_emissions(vec![same.clone()], &[0]);
    batch.append_rules(vec![same]);
    batch.retain_rules(|_| false);
    assert_eq!(batch.len(), 1);
    assert_eq!(batch.into_public().len(), 1);
}
