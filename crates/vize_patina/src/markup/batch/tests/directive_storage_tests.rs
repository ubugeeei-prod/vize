//! Keep the real default dispatch inline, including directive-only rules.

use super::super::{MarkupRules, RankedMarkupRule};
use crate::ir::TemplateSyntax;
use crate::markup::{
    LintL2Template, MarkupContext, MarkupDirective, MarkupDocument, MarkupRule, MarkupTraversal,
};
use crate::{LintContext, RuleRegistry};
use std::cell::RefCell;
use vize_l0::{Allocator, SmallVec};

#[test]
fn default_directive_dispatch_stays_inline_without_losing_registry_order() {
    let registry = RuleRegistry::default();
    for (jsx, expected_count) in [(true, 15), (false, 16)] {
        let rules: Vec<_> = registry
            .rules()
            .iter()
            .enumerate()
            .filter(|(_, rule)| !jsx || !rule.jsx_needs_lowering())
            .filter_map(|(rank, rule)| {
                rule.as_markup_rule()
                    .map(|rule| RankedMarkupRule::new(rank, rule))
            })
            .collect();
        let expected: Vec<_> = rules
            .iter()
            .filter(|rule| rule.traversal.enters_directives())
            .map(|rule| rule.rank)
            .collect();
        assert_eq!(
            expected.len(),
            expected_count,
            "real default directive rules"
        );
        let batch = MarkupRules::new(&rules);
        assert_eq!(
            batch
                .directives()
                .into_iter()
                .flatten()
                .map(|rule| rule.rank)
                .collect::<Vec<_>>(),
            expected,
            "every selected directive rule retains registry order"
        );
        assert!(!batch.inline.spilled(), "shared prefix stays inline");
        assert!(
            batch.directives()[1].is_empty(),
            "default directive dispatch stays in the shared inline prefix"
        );
    }
}

struct DirectiveProbe<'a> {
    rank: usize,
    seen: &'a RefCell<Vec<usize>>,
}

impl MarkupRule for DirectiveProbe<'_> {
    fn name(&self) -> &'static str {
        "test/directive-storage"
    }

    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::Directives
    }

    fn enter_directive<'a>(
        &self,
        _ctx: &mut MarkupContext<'_, 'a>,
        _element: &crate::markup::MarkupElement<'a>,
        _directive: &MarkupDirective<'a>,
    ) {
        self.seen.borrow_mut().push(self.rank);
    }
}

#[test]
fn inline_and_spilled_directive_dispatch_keep_every_real_callback_in_order() {
    const SOURCE: &str = "<div v-show=\"visible\"></div>";
    for count in [8, 9, 16, 17, 112, 113] {
        let seen = RefCell::new(Vec::new());
        let probes: Vec<_> = (0..count)
            .map(|rank| DirectiveProbe { rank, seen: &seen })
            .collect();
        let ranked: Vec<_> = probes
            .iter()
            .enumerate()
            .map(|(rank, rule)| RankedMarkupRule::new(rank, rule))
            .collect();
        let batch = MarkupRules::new(&ranked);
        assert!(!batch.inline.spilled());
        assert_eq!(batch.directives()[1].len(), count.saturating_sub(112));
        let allocator = Allocator::new();
        let lowered = LintL2Template::lower(&allocator, SOURCE);
        assert!(lowered.lowered().diagnostics.is_empty());
        let markup = lowered.markup();
        let document = MarkupDocument::from_l2(&markup, TemplateSyntax::Vue);
        let mut lint = LintContext::new(&allocator, SOURCE, "directives.vue");
        let mut context = MarkupContext::new(&mut lint, &document);
        document.visit_with(&batch, &mut context);
        assert_eq!(*seen.borrow(), (0..count).collect::<Vec<_>>());
    }
}

#[test]
fn the_extra_inline_storage_is_explicit() {
    assert_eq!(
        std::mem::size_of::<SmallVec<[&RankedMarkupRule<'_>; 16]>>(),
        std::mem::size_of::<SmallVec<[&RankedMarkupRule<'_>; 8]>>()
            + 8 * std::mem::size_of::<&RankedMarkupRule<'_>>()
    );
}
