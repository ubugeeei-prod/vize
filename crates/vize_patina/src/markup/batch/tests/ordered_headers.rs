//! The new declaration is default-false, explicit and cached per instance.

use crate::markup::{MarkupRule, MarkupRuleRequirements, MarkupTraversal, RankedMarkupRule};
use std::cell::Cell;

struct Probe {
    traversal: MarkupTraversal,
    headers: bool,
    ordered: Cell<bool>,
    reads: Cell<usize>,
}

impl MarkupRule for Probe {
    fn name(&self) -> &'static str {
        "vue/no-template-key"
    }
    fn traversal(&self) -> MarkupTraversal {
        self.traversal
    }
    fn markup_requirements(&self, _: MarkupTraversal) -> MarkupRuleRequirements {
        self.reads.set(self.reads.get() + 1);
        MarkupRuleRequirements {
            source_headers_only: self.headers,
            ordered_source_headers: self.ordered.replace(false),
            ..MarkupRuleRequirements::default()
        }
    }
}

#[test]
fn only_explicit_document_header_consumers_retain_ordered_publication() {
    assert!(!MarkupRuleRequirements::default().ordered_source_headers);
    for traversal in [
        MarkupTraversal::Document,
        MarkupTraversal::Full,
        MarkupTraversal::Elements,
    ] {
        for headers in [false, true] {
            for ordered in [false, true] {
                let probe = Probe {
                    traversal,
                    headers,
                    ordered: Cell::new(ordered),
                    reads: Cell::new(0),
                };
                let ranked = RankedMarkupRule::new(0, &probe);
                let admitted = traversal == MarkupTraversal::Document && headers && ordered;
                assert_eq!(ranked.ordered_source_headers(), admitted);
                assert_eq!(ranked.ordered_source_headers(), admitted);
                assert_eq!(probe.reads.get(), 1);
                let next_epoch = RankedMarkupRule::new(0, &probe);
                assert!(!next_epoch.ordered_source_headers());
                assert_eq!(probe.reads.get(), 2);
            }
        }
    }
}

#[test]
fn ranked_packet_uses_the_existing_target_footprint() {
    #[cfg(target_pointer_width = "64")]
    assert_eq!(std::mem::size_of::<RankedMarkupRule<'_>>(), 48);
    #[cfg(target_pointer_width = "32")]
    assert_eq!(std::mem::size_of::<RankedMarkupRule<'_>>(), 24);
    // The public requirement packet gains one bool. This ABI cost is explicit;
    // equal persistent ranked storage does not establish neutral codegen.
    assert_eq!(std::mem::size_of::<MarkupRuleRequirements>(), 5);
}
