//! Compare the private borrowed finish with the unchanged consuming owner.

use crate::context::{CallbackSite, LintContext};
use crate::diagnostic::{DiagnosticBatch, Fix, LintDiagnostic, TextEdit};
use vize_l0::Allocator;

const SOURCE: &str = "<div>雪😀</div>\r\n";

fn findings(context: &mut LintContext<'_>, ordered: bool, operational: bool) {
    if ordered {
        context.enable_callback_order();
        context.record_callback_site(CallbackSite::Element(0));
        context.record_callback_site(CallbackSite::Text(5));
        context.replay_callback_site(CallbackSite::Text(5));
        context.set_callback_rule(9);
    }
    // Equal payloads must retain their distinct original emission identities.
    let duplicate = LintDiagnostic::warn("test/finish", "same finding", 5, 8)
        .with_help("keep 雪")
        .with_label("authored 雪", 5, 8)
        .with_fix(Fix::new("replace 雪", TextEdit::replace(5, 8, "氷")));
    context.report(duplicate.clone());
    if ordered {
        context.replay_callback_site(CallbackSite::Element(0));
        context.set_callback_rule(2);
    }
    if operational {
        context.report_operational(duplicate);
    } else {
        context.report(duplicate);
    }
    context.report(LintDiagnostic::error("test/finish", "last finding", 0, 4));
}

#[test]
fn borrowed_finish_keeps_complete_packets_counts_order_and_operational_identity() {
    let arena = Allocator::new();
    for ordered in [false, true] {
        for operational in [false, true] {
            let mut original = LintContext::new(&arena, SOURCE, "Owner.vue");
            let mut borrowed = LintContext::new(&arena, SOURCE, "Owner.vue");
            findings(&mut original, ordered, operational);
            findings(&mut borrowed, ordered, operational);
            let counts = (original.error_count(), original.warning_count());
            assert_eq!(counts, (1, 2));
            assert_eq!(counts, (borrowed.error_count(), borrowed.warning_count()));
            // This remains the pre-change consuming implementation, including
            // its origin tagging and original callback-order permutation.
            let mut expected = original.into_entries();
            let mut actual = borrowed.take_entries();
            assert_eq!(format!("{actual:?}"), format!("{expected:?}"));
            assert_eq!(actual.len(), 3);
            assert_eq!(actual[0].message, "same finding");
            assert_eq!(actual.iter().filter(|row| row.fix.is_some()).count(), 2);
            let mut expected_policy_visits = 0;
            let mut actual_policy_visits = 0;
            expected.retain_rules(|_| {
                expected_policy_visits += 1;
                false
            });
            actual.retain_rules(|_| {
                actual_policy_visits += 1;
                false
            });
            assert_eq!(actual_policy_visits, expected_policy_visits);
            assert_eq!(actual_policy_visits, if operational { 2 } else { 3 });
            assert_eq!(actual.len(), usize::from(operational));
            assert_eq!(format!("{actual:?}"), format!("{expected:?}"));
            assert!(borrowed.diagnostics.is_empty());
            assert!(!borrowed.callback_order_enabled());
            drop(borrowed);
        }
    }
}

#[test]
fn ordinary_borrowed_finish_transfers_the_original_vector_without_reallocation() {
    let arena = Allocator::new();
    for populated in [false, true] {
        let mut context = LintContext::new(&arena, SOURCE, "Plain.vue");
        if populated {
            findings(&mut context, false, false);
        }
        let original_pointer = context.diagnostics.as_ptr();
        let original_capacity = context.diagnostics.capacity();
        let original_len = context.diagnostics.len();
        let DiagnosticBatch::Plain(entries) = context.take_entries() else {
            panic!("ordinary findings must retain the plain owning vector");
        };
        assert_eq!(entries.as_ptr(), original_pointer);
        assert_eq!(entries.capacity(), original_capacity);
        assert_eq!(entries.len(), original_len);
        assert!(context.diagnostics.is_empty());
        assert_eq!(context.diagnostics.capacity(), 0);
        drop(context);
    }
}
