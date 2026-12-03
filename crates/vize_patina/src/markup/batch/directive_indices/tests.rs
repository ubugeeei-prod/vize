use super::{DirectiveIndexError, DirectiveIndices};
use crate::ir::{ByteRange, TemplateSyntax};
use crate::markup::{
    MarkupContext, MarkupDocument, MarkupRule, MarkupRules, MarkupTraversal, RankedMarkupRule,
};
use crate::{LintContext, Severity};
use std::cell::Cell;
use vize_l0::Allocator;

fn positions(indices: &DirectiveIndices) -> Vec<usize> {
    indices.positions().collect::<Result<Vec<_>, _>>().unwrap()
}

#[test]
fn promotion_preserves_all_positions_including_duplicates_and_empty_storage() {
    for count in [0, 1, 8, 15, 16, 17, 33, 129] {
        let expected: Vec<_> = (0..count).map(|position| (position * 7) % 13).collect();
        let mut indices = DirectiveIndices::new();
        for &position in &expected {
            indices.push(position);
        }
        assert_eq!(positions(&indices), expected);
        assert_eq!(indices.is_empty(), count == 0);
        assert_eq!(matches!(indices, DirectiveIndices::Wide(_)), count > 16);
    }
}

#[test]
fn checked_narrow_limit_preserves_the_triggering_wide_position_once() {
    let mut indices = DirectiveIndices::new();
    indices.push(3);
    if let Ok(last_narrow) = usize::try_from(u32::MAX) {
        indices.push(last_narrow);
        assert!(matches!(indices, DirectiveIndices::Narrow(_)));
        if let Some(first_wide) = last_narrow.checked_add(1) {
            indices.push(first_wide);
            indices.push(3);
            assert!(matches!(indices, DirectiveIndices::Wide(_)));
            assert_eq!(positions(&indices), [3, last_narrow, first_wide, 3]);
        }
    }
}

struct Probe {
    traversal: MarkupTraversal,
    reads: Cell<usize>,
}

impl MarkupRule for Probe {
    fn name(&self) -> &'static str {
        self.reads.set(self.reads.get() + 1);
        "test/directive-index"
    }

    fn traversal(&self) -> MarkupTraversal {
        self.reads.set(self.reads.get() + 1);
        self.traversal
    }
}

#[test]
fn original_slice_positions_preserve_ranks_and_repeated_rule_objects_without_getter_reads() {
    let directive = Probe {
        traversal: MarkupTraversal::Directives,
        reads: Cell::new(0),
    };
    let other = Probe {
        traversal: MarkupTraversal::ElementsAndText,
        reads: Cell::new(0),
    };
    let arena = Allocator::new();
    let source = "<div/>";
    let (root, errors) = vize_armature::Parser::new(&arena, source).parse();
    assert!(errors.is_empty());
    let document = MarkupDocument::new(&root, TemplateSyntax::Vue);
    for count in [0, 1, 8, 16, 17, 40] {
        let entries: Vec<_> = (0..count)
            .map(|position| {
                let rule: &dyn MarkupRule = if position % 3 == 1 {
                    &other
                } else {
                    &directive
                };
                RankedMarkupRule::new((count - position) % 5, rule)
            })
            .collect();
        let expected: Vec<_> = entries
            .iter()
            .enumerate()
            .filter(|(_, entry)| entry.traversal.enters_directives())
            .map(|(position, entry)| (position, entry.rank()))
            .collect();
        let reads = (directive.reads.get(), other.reads.get());
        let batch = MarkupRules::new(&entries);
        assert_eq!(batch.is_empty(), entries.is_empty());
        let mut lint = LintContext::new(&arena, source, "Positions.vue");
        let mut context = MarkupContext::new(&mut lint, &document);
        let mut observed = Vec::new();
        batch.each_directive(&mut context, ByteRange::new(0, 0), |entry, _| {
            let position = entries
                .iter()
                .position(|candidate| core::ptr::eq(candidate, entry))
                .unwrap();
            observed.push((position, entry.rank()));
        });
        assert_eq!(observed, expected);
        assert_eq!((directive.reads.get(), other.reads.get()), reads);
        assert!(lint.into_diagnostics().is_empty());
    }
}

#[test]
fn invalid_internal_position_is_an_operational_error_instead_of_a_skipped_callback() {
    let arena = Allocator::new();
    let source = "<!-- eslint-disable -->\n<div/>";
    let (root, errors) = vize_armature::Parser::new(&arena, source).parse();
    assert!(errors.is_empty());
    let document = MarkupDocument::new(&root, TemplateSyntax::Vue);
    let mut batch = MarkupRules::new(&[]);
    batch.directives.push(4);
    let mut lint = LintContext::new(&arena, source, "Invalid.vue");
    let mut context = MarkupContext::new(&mut lint, &document);
    let callbacks = Cell::new(0);
    batch.each_directive(&mut context, ByteRange::new(0, 0), |_, _| {
        callbacks.set(callbacks.get() + 1)
    });
    assert_eq!(callbacks.get(), 0);
    assert_eq!(lint.error_count, 1);
    assert_eq!(lint.warning_count, 0);
    let mut entries = lint.into_entries();
    entries.retain_rules(|_| false);
    let diagnostics: Vec<_> = entries.iter().collect();
    assert_eq!(diagnostics.len(), 1);
    let diagnostic = diagnostics.first().unwrap();
    assert_eq!(diagnostic.rule_name, "internal/markup-rule-index");
    assert_eq!(diagnostic.severity, Severity::Error);
    assert_eq!((diagnostic.start, diagnostic.end), (0, 0));
    assert!(diagnostic.help.is_none());
    assert!(diagnostic.labels.is_empty());
    assert!(diagnostic.fix.is_none());
    assert_eq!(
        diagnostic.message.as_str(),
        "An internal markup rule position is invalid: position 4 is outside the retained rule slice"
    );
}

#[test]
fn an_existing_internal_conversion_failure_stays_visible_after_later_pushes() {
    let error = DirectiveIndexError::Unrepresentable(u32::MAX);
    let mut indices = DirectiveIndices::Invalid(error);
    indices.push(0);
    assert!(!indices.is_empty());
    assert_eq!(indices.positions().collect::<Vec<_>>(), [Err(error)]);
}
