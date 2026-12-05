//! Cache boundaries use the existing independent single-rule callback oracle.

use super::super::super::observe_constructions;
use super::super::{Trace, expected_trace, linter};
use super::{Event, Recorder};
use crate::context::LintContext;
use crate::ir::TemplateSyntax;
use crate::markup::{
    MarkupContext, MarkupDocument, MarkupRule, MarkupRuleRequirements, MarkupRules,
    MarkupTraversal, RankedMarkupRule,
};
use std::cell::{Cell, RefCell};
use vize_atelier_jsx::JsxLang;
use vize_l0::Allocator;

const SOURCE: &str = "<div id='雪' v-probe='value'>text{{ expr }}<template v-if='ok'></template><template v-else></template><i v-for='item in items'></i></div>";

fn visit<'a>(arena: &'a Allocator, document: &MarkupDocument<'a>, rule: &impl MarkupRule) {
    let mut lint = LintContext::new(arena, SOURCE, "Cache.vue");
    document.visit_with(rule, &mut MarkupContext::new(&mut lint, document));
}

fn independent_full_trace<'a>(arena: &'a Allocator, document: &MarkupDocument<'a>) -> Vec<Event> {
    let trace = RefCell::new(Vec::new());
    visit(
        arena,
        document,
        &Recorder {
            id: 7,
            traversal: MarkupTraversal::Full,
            trace: &trace,
        },
    );
    // Preserve the original storage oracle's callback-group contract: a full
    // rule's bindings belong to its element entry, before other hook groups.
    let mut groups: Vec<Vec<Event>> = Vec::new();
    for event in trace.into_inner() {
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
    groups.into_iter().flatten().collect()
}

#[test]
fn empty_first_use_constructs_once_and_some_empty_ignores_other_rules() {
    let arena = Allocator::new();
    let (root, errors) = vize_armature::Parser::new(&arena, SOURCE).parse();
    assert!(errors.is_empty(), "{errors:?}");
    let document = MarkupDocument::new(&root, TemplateSyntax::Vue);
    assert!(!independent_full_trace(&arena, &document).is_empty());
    let trace = RefCell::new(Vec::new());
    let other = Recorder {
        id: 7,
        traversal: MarkupTraversal::Full,
        trace: &trace,
    };
    let replacement = [RankedMarkupRule::new(4, &other)];
    let empty = [];
    let mut cache = None;
    let (_, constructions) = observe_constructions(|| {
        for rules in [&empty[..], &replacement[..], &empty[..]] {
            let batch = MarkupRules::get_or_insert(&mut cache, rules);
            assert!(batch.rules.is_empty());
            assert_eq!(batch.total(), 0);
            assert_eq!(batch.inline.capacity(), 112);
            assert!(!batch.inline.spilled());
            assert!(batch.overflow.is_empty() && batch.wide_ends.is_none());
            visit(&arena, &document, batch);
        }
    });
    assert_eq!(constructions, vec![[0; 6]]);
    assert!(cache.is_some());
    assert!(trace.borrow().is_empty());
}

struct DocumentFlags<'a> {
    recorder: Recorder<'a>,
    reads: &'a Cell<usize>,
}

impl MarkupRule for DocumentFlags<'_> {
    fn name(&self) -> &'static str {
        self.recorder.name()
    }
    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::Document
    }
    fn markup_requirements(&self, _: MarkupTraversal) -> MarkupRuleRequirements {
        self.reads.set(self.reads.get() + 1);
        MarkupRuleRequirements {
            original_element_syntax: true,
            original_jsx_template_phase: true,
            original_listener_syntax: true,
        }
    }
    fn enter_document(&self, ctx: &mut MarkupContext<'_, '_>, document: &MarkupDocument) {
        self.recorder.enter_document(ctx, document);
    }
}

#[test]
fn document_only_first_use_keeps_real_flags_without_rereading_requirements() {
    let arena = Allocator::new();
    let (root, errors) = vize_armature::Parser::new(&arena, SOURCE).parse();
    assert!(errors.is_empty(), "{errors:?}");
    let document = MarkupDocument::new(&root, TemplateSyntax::Vue);
    let trace = RefCell::new(Vec::new());
    let reads = Cell::new(0);
    let rule = DocumentFlags {
        recorder: Recorder {
            id: 7,
            traversal: MarkupTraversal::Document,
            trace: &trace,
        },
        reads: &reads,
    };
    let ranked = RankedMarkupRule::new(4, &rule);
    assert!(ranked.retains_original_jsx_template_phase());
    let rules = [ranked];
    visit(&arena, &document, &rule);
    let expected = std::mem::take(&mut *trace.borrow_mut());
    assert_eq!(expected.len(), 1);
    let prior_reads = reads.get();
    let mut cache = None;
    let (_, constructions) = observe_constructions(|| {
        for _ in 0..2 {
            let batch = MarkupRules::get_or_insert(&mut cache, &rules);
            assert_eq!(batch.total(), 0);
            assert_eq!(batch.traversal(), MarkupTraversal::Document);
            assert!(batch.requires_original_element_syntax());
            assert!(batch.requires_original_listener_syntax());
            visit(&arena, &document, batch);
        }
    });
    assert_eq!(constructions, vec![[0; 6]]);
    assert_eq!(reads.get(), prior_reads);
    assert_eq!(*trace.borrow(), expected.repeat(2));
}

#[test]
fn some_ignores_different_rules_and_repeated_walks_keep_the_independent_trace() {
    let arena = Allocator::new();
    let (root, errors) = vize_armature::Parser::new(&arena, SOURCE).parse();
    assert!(errors.is_empty(), "{errors:?}");
    let document = MarkupDocument::new(&root, TemplateSyntax::Vue);
    let expected = independent_full_trace(&arena, &document);
    assert!(expected.iter().any(|event| event.1 == "binding"));
    assert!(expected.iter().any(|event| event.1 == "conditional"));
    assert!(expected.iter().any(|event| event.1 == "list"));
    let trace = RefCell::new(Vec::new());
    let full = Recorder {
        id: 7,
        traversal: MarkupTraversal::Full,
        trace: &trace,
    };
    let different = Recorder {
        id: 99,
        traversal: MarkupTraversal::Directives,
        trace: &trace,
    };
    let rules = [RankedMarkupRule::new(4, &full)];
    let replacement = [RankedMarkupRule::new(0, &different)];
    let mut cache = None;
    let (_, constructions) = observe_constructions(|| {
        for input in [&rules[..], &replacement[..], &replacement[..]] {
            let batch = MarkupRules::get_or_insert(&mut cache, input);
            assert_eq!(batch.rules[0].rank(), 4);
            visit(&arena, &document, batch);
        }
    });
    assert_eq!(constructions, vec![[1; 6]]);
    assert_eq!(*trace.borrow(), expected.repeat(3));
}

#[test]
fn zero_jsx_roots_keep_complete_legacy_packets_and_construct_no_cache() {
    let trace = Trace::default();
    let actual = linter(true, true, &trace);
    let original = linter(false, true, &Trace::default());
    for lang in [JsxLang::Jsx, JsxLang::Tsx] {
        for source in ["", "const x = 1;"] {
            let expected = original.lint_jsx(source, "NoRoots.tsx", lang);
            let (result, constructions) =
                observe_constructions(|| actual.lint_jsx(source, "NoRoots.tsx", lang));
            assert!(constructions.is_empty());
            assert_eq!(format!("{result:?}"), format!("{expected:?}"));
            assert_eq!(
                std::mem::take(&mut *trace.lock().unwrap()),
                expected_trace(2, 0)
            );
        }
    }
}
