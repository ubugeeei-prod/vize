//! Compare category batching with the independent single-rule callback walk.

use crate::context::LintContext;
use crate::ir::{ByteRange, TemplateSyntax};
use crate::markup::{
    MarkupBinding, MarkupConditional, MarkupContext, MarkupDirective, MarkupDocument,
    MarkupElement, MarkupList, MarkupRule, MarkupRules, MarkupText, MarkupTraversal,
    RankedMarkupRule,
};
use std::cell::RefCell;
use vize_l0::Allocator;

type Event = (usize, &'static str, u32, u32, u32);

struct Recorder<'a> {
    id: usize,
    traversal: MarkupTraversal,
    trace: &'a RefCell<Vec<Event>>,
}

impl Recorder<'_> {
    fn record(
        &self,
        ctx: &mut MarkupContext<'_, '_>,
        kind: &'static str,
        owner: u32,
        range: ByteRange,
    ) {
        assert_eq!(ctx.lint().current_rule, "test/all-callbacks");
        self.trace
            .borrow_mut()
            .push((self.id, kind, owner, range.start, range.end));
    }
}

impl MarkupRule for Recorder<'_> {
    fn name(&self) -> &'static str {
        "test/all-callbacks"
    }
    fn traversal(&self) -> MarkupTraversal {
        self.traversal
    }

    fn enter_document(&self, ctx: &mut MarkupContext<'_, '_>, _: &MarkupDocument) {
        self.record(ctx, "document", 0, ByteRange::new(0, 0));
    }
    fn enter_element<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        self.record(ctx, "element", element.range().start, element.range());
    }
    fn enter_attributes<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        self.record(ctx, "attributes", element.range().start, element.range());
    }
    fn enter_binding<'a>(
        &self,
        ctx: &mut MarkupContext<'_, 'a>,
        element: &MarkupElement<'a>,
        binding: &MarkupBinding<'a>,
    ) {
        self.record(ctx, "binding", element.range().start, binding.range());
    }
    fn enter_directive<'a>(
        &self,
        ctx: &mut MarkupContext<'_, 'a>,
        element: &MarkupElement<'a>,
        directive: &MarkupDirective<'a>,
    ) {
        self.record(ctx, "directive", element.range().start, directive.range());
    }
    fn enter_text<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, text: &MarkupText<'a>) {
        self.record(ctx, "text", text.range().start, text.range());
    }
    fn enter_interpolation(&self, ctx: &mut MarkupContext<'_, '_>, range: ByteRange) {
        self.record(ctx, "interpolation", range.start, range);
    }
    fn enter_conditional<'a>(
        &self,
        ctx: &mut MarkupContext<'_, 'a>,
        conditional: &MarkupConditional<'a>,
    ) {
        self.record(
            ctx,
            "conditional",
            conditional.range().start,
            conditional.range(),
        );
    }
    fn enter_list<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, list: &MarkupList<'a>) {
        self.record(ctx, "list", list.range().start, list.range());
    }
    fn exit_element<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        self.record(ctx, "exit", element.range().start, element.range());
    }
}

#[test]
fn every_callback_matches_independent_visits_across_inline_and_overflow_categories() {
    let source = "<div id='雪' v-probe='value'>text{{ expr }}<template v-if='ok'></template><template v-else></template><i v-for='item in items'></i></div>";
    let arena = Allocator::new();
    let (root, errors) = vize_armature::Parser::new(&arena, source).parse();
    assert!(
        errors.is_empty(),
        "callback fixture must parse cleanly: {errors:?}"
    );
    let document = MarkupDocument::new(&root, TemplateSyntax::Vue);
    let reference = RefCell::new(Vec::new());
    let mut lint = LintContext::new(&arena, source, "All.vue");
    document.visit_with(
        &Recorder {
            id: 0,
            traversal: MarkupTraversal::Full,
            trace: &reference,
        },
        &mut MarkupContext::new(&mut lint, &document),
    );
    let single = reference.into_inner();
    let kinds: std::collections::BTreeSet<_> = single.iter().map(|event| event.1).collect();
    assert_eq!(
        kinds,
        [
            "document",
            "element",
            "attributes",
            "binding",
            "directive",
            "text",
            "interpolation",
            "conditional",
            "list",
            "exit"
        ]
        .into_iter()
        .collect()
    );
    // Each full-rule element entry and its bindings form one callback group;
    // all other single-rule callbacks each form their own group.
    let mut groups: Vec<Vec<Event>> = Vec::new();
    for event in single {
        if event.1 == "binding"
            && let Some(group) = groups.iter_mut().rev().find(|group| {
                group
                    .first()
                    .is_some_and(|first| first.1 == "element" && first.2 == event.2)
            })
            && group
                .first()
                .is_some_and(|first| first.1 == "element" && first.2 == event.2)
        {
            group.push(event);
        } else {
            groups.push(vec![event]);
        }
    }
    for (mode, count) in ["full", "elements", "directives", "mixed"]
        .into_iter()
        .flat_map(|mode| {
            [
                0, 1, 17, 18, 21, 24, 26, 27, 40, 52, 65, 104, 105, 112, 113, 128,
            ]
            .map(|count| (mode, count))
        })
        .chain([("e64-d50", 114)])
        .chain((65..=73).map(|count| ("main-inline", count)))
    {
        let trace = RefCell::new(Vec::new());
        let recorders: Vec<_> = (0..count)
            .rev()
            .map(|id| Recorder {
                id,
                traversal: match mode {
                    "elements" => MarkupTraversal::Elements,
                    "directives" => MarkupTraversal::Directives,
                    "e64-d50" => {
                        if id < 64 {
                            MarkupTraversal::Elements
                        } else {
                            MarkupTraversal::Directives
                        }
                    }
                    "main-inline" => match id {
                        0..8 => MarkupTraversal::Full,
                        8..64 => MarkupTraversal::Elements,
                        _ => MarkupTraversal::Directives,
                    },
                    "mixed" => match id % 11 {
                        0 => MarkupTraversal::Full,
                        1 => MarkupTraversal::Elements,
                        2 => MarkupTraversal::Bindings,
                        3 => MarkupTraversal::Directives,
                        4 => MarkupTraversal::AttributesAndLists,
                        5 => MarkupTraversal::ElementsAndText,
                        6 => MarkupTraversal::ElementsAndInterpolations,
                        7 => MarkupTraversal::ElementsAndDirectives,
                        8 => MarkupTraversal::Batch,
                        9 => MarkupTraversal::BatchWithConditionals,
                        _ => MarkupTraversal::Document,
                    },
                    _ => MarkupTraversal::Full,
                },
                trace: &trace,
            })
            .collect();
        // Reference each actual traversal independently; expected membership
        // comes from the ordinary visitor's observed callbacks, not predicates
        // copied from the batched category implementation.
        let individual: Vec<Vec<Event>> = recorders
            .iter()
            .map(|rule| {
                let events = RefCell::new(Vec::new());
                let mut lint = LintContext::new(&arena, source, "All.vue");
                document.visit_with(
                    &Recorder {
                        id: rule.id,
                        traversal: rule.traversal,
                        trace: &events,
                    },
                    &mut MarkupContext::new(&mut lint, &document),
                );
                events.into_inner()
            })
            .collect();
        let rules: Vec<_> = recorders
            .iter()
            .map(|rule| RankedMarkupRule::new(rule.id % 5, rule))
            .collect();
        let (mut batch, constructions) =
            super::super::observe_constructions(|| MarkupRules::new(&rules));
        let mut lint = LintContext::new(&arena, source, "All.vue");
        document.visit_with(&batch, &mut MarkupContext::new(&mut lint, &document));
        let expected: Vec<_> = groups
            .iter()
            .flat_map(|group| {
                recorders
                    .iter()
                    .zip(&individual)
                    .flat_map(move |(rule, observed)| {
                        group.iter().filter_map(move |event| {
                            let expected = (rule.id, event.1, event.2, event.3, event.4);
                            observed.contains(&expected).then_some(expected)
                        })
                    })
            })
            .collect();
        assert_eq!(
            *trace.borrow(),
            expected,
            "registry mode={mode} count={count}"
        );
        println!(
            "callback-storage mode={mode} count={count} struct_bytes={} struct_align={} memberships={} inline_len={} inline_capacity={} overflow_len={}",
            std::mem::size_of_val(&batch),
            std::mem::align_of_val(&batch),
            batch.total(),
            batch.inline.len(),
            batch.inline.capacity(),
            batch.overflow.len()
        );
        assert_eq!(batch.total(), batch.inline.len() + batch.overflow.len());
        assert_eq!(batch.inline.len(), batch.total().min(112));
        assert_eq!(batch.inline.capacity(), 112);
        assert!(!batch.inline.spilled());
        assert_eq!(batch.overflow.len(), batch.total().saturating_sub(112));
        if mode == "main-inline" {
            // Eight Full + 56 Elements + 1..=9 Directives cross the old
            // directive capacity without exceeding another current-main cap.
            let directives = count - 64;
            let memberships: [usize; 6] = [64, 8, 8, 8, 8 + directives, 8];
            let baseline_caps = [64, 8, 8, 8, 16, 8];
            assert_eq!(constructions, vec![memberships]);
            assert_eq!(batch.total(), memberships.iter().sum::<usize>());
            assert_eq!(batch.total(), 104 + directives);
            let baseline_inline = memberships
                .iter()
                .zip(baseline_caps)
                .all(|(used, capacity)| *used <= capacity);
            assert_eq!(batch.overflow.is_empty(), baseline_inline);
            assert_eq!(batch.overflow.len(), usize::from(directives == 9));
            // At 113 the shared tail splits the final conditional category;
            // its complete order is checked against the independent visits.
            let [conditional_inline, conditional_overflow] = batch.conditionals();
            assert_eq!(conditional_overflow.len(), usize::from(directives == 9));
            assert_eq!(conditional_inline.len() + conditional_overflow.len(), 8);
            assert!(batch.wide_ends.is_none());
        }
        // Exercise wide boundary lookup with complete real callbacks without
        // allocating billions of entries on native just to cross u32::MAX.
        batch.wide_ends = Some(Box::new([
            batch.elements_end as usize,
            batch.attributes_end as usize,
            batch.text_end as usize,
            batch.interpolations_end as usize,
            batch.directives_end as usize,
        ]));
        batch.elements_end = 0;
        batch.attributes_end = 0;
        batch.text_end = 0;
        batch.interpolations_end = 0;
        batch.directives_end = 0;
        trace.borrow_mut().clear();
        let mut lint = LintContext::new(&arena, source, "All.vue");
        document.visit_with(&batch, &mut MarkupContext::new(&mut lint, &document));
        assert_eq!(
            *trace.borrow(),
            expected,
            "wide boundaries mode={mode} count={count}"
        );
    }
}

#[test]
fn wide_boundaries_are_owned_only_after_the_compact_limit() {
    use super::super::super::storage::{CallbackOffset, wide_ends};
    let limit = CallbackOffset::MAX as usize;
    let compact = [0, 1, 2, limit - 1, limit];
    assert!(wide_ends(compact).is_none());
    let wide = [0, 1, 2, limit, limit + 1];
    assert_eq!(wide_ends(wide).as_deref(), Some(&wide));
}

#[test]
fn shared_prefix_preserves_current_main_total_capacity_and_target_layout() {
    use super::super::super::CALLBACK_INLINE_CAPACITY;
    assert_eq!(
        CALLBACK_INLINE_CAPACITY,
        [64, 8, 8, 8, 16, 8].iter().sum::<usize>()
    );
    #[cfg(target_pointer_width = "64")]
    assert_eq!(std::mem::size_of::<MarkupRules<'_>>(), 968);
    #[cfg(target_pointer_width = "32")]
    assert_eq!(std::mem::size_of::<MarkupRules<'_>>(), 484);
    assert_eq!(
        std::mem::align_of::<MarkupRules<'_>>(),
        std::mem::align_of::<usize>()
    );
}

mod cache;
