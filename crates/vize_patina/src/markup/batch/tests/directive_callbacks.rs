#[cfg(test)]
mod tests {
    use std::cell::RefCell;
    use std::mem::{align_of, size_of};

    use super::super::super::DIRECTIVE_INLINE_CAPACITY;

    use crate::context::{CallbackSite, LintContext};
    use crate::ir::TemplateSyntax;
    use crate::markup::{
        MarkupContext, MarkupDirective, MarkupDocument, MarkupElement, MarkupRule, MarkupRules,
        MarkupTraversal, RankedMarkupRule,
    };
    use vize_l0::{Allocator, SmallVec};

    type Visit = (&'static str, u32, u32);

    struct DirectiveProbe<'trace> {
        name: &'static str,
        traversal: MarkupTraversal,
        calls: &'trace RefCell<Vec<Visit>>,
    }

    impl MarkupRule for DirectiveProbe<'_> {
        fn name(&self) -> &'static str {
            self.name
        }

        fn traversal(&self) -> MarkupTraversal {
            self.traversal
        }

        fn enter_directive<'a>(
            &self,
            ctx: &mut MarkupContext<'_, 'a>,
            _element: &MarkupElement<'a>,
            directive: &MarkupDirective<'a>,
        ) {
            let range = directive.range();
            assert_eq!(ctx.lint().current_rule, self.name);
            self.calls
                .borrow_mut()
                .push((self.name, range.start, range.end));
            ctx.lint().warn_at(self.name, range);
        }
    }

    #[test]
    fn directive_callbacks_preserve_arrival_and_publication_order_across_batch_boundaries() {
        let source = "<!-- 日本語 -->\r\n<div v-first=\"one\" v-second=\"two\"></div>";
        let arena = Allocator::new();
        let (root, errors) = vize_armature::Parser::new(&arena, source).parse();
        assert!(errors.is_empty());
        let document = MarkupDocument::new(&root, TemplateSyntax::Vue);
        let element_start = u32::try_from(source.find("<div").unwrap()).unwrap();
        let ranges = ["v-first=\"one\"", "v-second=\"two\""].map(|raw| {
            let start = u32::try_from(source.find(raw).unwrap()).unwrap();
            (start, start + u32::try_from(raw.len()).unwrap())
        });
        let names = ["test/directive-even", "test/directive-odd"];

        for count in [0, 1, 8, 9, 16, 17, 40] {
            for force_scan in [false, true] {
                for record_order in [false, true] {
                    let calls = RefCell::new(Vec::new());
                    let probes = [
                        DirectiveProbe {
                            name: names[0],
                            traversal: MarkupTraversal::Directives,
                            calls: &calls,
                        },
                        DirectiveProbe {
                            name: names[1],
                            traversal: MarkupTraversal::Directives,
                            calls: &calls,
                        },
                        DirectiveProbe {
                            name: "test/unrelated-element",
                            traversal: MarkupTraversal::Elements,
                            calls: &calls,
                        },
                    ];
                    let mut entries = Vec::new();
                    for position in 0..count {
                        if position % 3 == 0 {
                            entries.push(RankedMarkupRule::new(2, &probes[2]));
                        }
                        entries.push(RankedMarkupRule::new(
                            (count - position) % 5,
                            &probes[position % 2],
                        ));
                    }
                    let mut batch = MarkupRules::new(&entries);
                    assert_eq!(batch.directives.len(), count);
                    let ordinals: Vec<_> = batch
                        .directives
                        .iter()
                        .map(|&ordinal| ordinal as usize)
                        .collect();
                    let expected_ordinals: Vec<_> = entries
                        .iter()
                        .enumerate()
                        .filter(|(_, entry)| entry.traversal.enters_directives())
                        .map(|(ordinal, _)| ordinal)
                        .collect();
                    assert_eq!(ordinals, expected_ordinals);
                    assert_eq!(
                        batch.directives.spilled(),
                        count > DIRECTIVE_INLINE_CAPACITY
                    );
                    assert!(!batch.scan_directives);
                    if force_scan {
                        // Exercise the oversized-slice policy without allocating
                        // more than u32::MAX ranked rules in a unit test.
                        batch.directives.clear();
                        batch.scan_directives = count != 0;
                    }
                    let mut lint = LintContext::new(&arena, source, "DirectiveOrder.vue");
                    if record_order {
                        lint.enable_callback_order();
                        for (start, _) in ranges {
                            lint.record_callback_site(CallbackSite::Directive(
                                element_start,
                                start,
                            ));
                        }
                    }
                    {
                        let mut context = MarkupContext::new(&mut lint, &document);
                        document.visit_with(&batch, &mut context);
                    }
                    let expected_calls: Vec<_> = ranges
                        .iter()
                        .flat_map(|&(start, end)| {
                            (0..count).map(move |position| (names[position % 2], start, end))
                        })
                        .collect();
                    assert_eq!(*calls.borrow(), expected_calls);
                    assert_eq!(lint.warning_count, 2 * count);
                    assert_eq!(lint.error_count, 0);

                    let mut positions: Vec<_> = (0..count).collect();
                    if record_order {
                        positions.sort_by_key(|position| (count - position) % 5);
                    }
                    let expected: Vec<_> = ranges
                        .iter()
                        .flat_map(|&(start, end)| {
                            positions
                                .iter()
                                .map(move |position| (names[position % 2], start, end))
                        })
                        .collect();
                    let diagnostics = lint.into_diagnostics();
                    let actual: Vec<_> = diagnostics
                        .iter()
                        .map(|row| {
                            assert_eq!(row.message.as_str(), row.rule_name);
                            (row.rule_name, row.start, row.end)
                        })
                        .collect();
                    assert_eq!(actual, expected);
                }
            }
        }
    }

    #[test]
    fn directive_ordinals_keep_the_original_reference_layout_budget() {
        // Frozen field types from the eight-reference implementation. Keep the
        // complete batch budget as well as the directive bucket budget fixed.
        struct OriginalLayout<'r> {
            _rules: &'r [RankedMarkupRule<'r>],
            _elements_and_bindings: SmallVec<[&'r RankedMarkupRule<'r>; 64]>,
            _attributes_and_lists: SmallVec<[&'r RankedMarkupRule<'r>; 8]>,
            _text_and_exits: SmallVec<[&'r RankedMarkupRule<'r>; 8]>,
            _interpolations: SmallVec<[&'r RankedMarkupRule<'r>; 8]>,
            _directives: SmallVec<[&'r RankedMarkupRule<'r>; 8]>,
            _conditionals: SmallVec<[&'r RankedMarkupRule<'r>; 8]>,
            _has_bindings: bool,
            _requires_original_element_syntax: bool,
            _requires_original_listener_syntax: bool,
        }
        type OriginalBucket<'r> = SmallVec<[&'r RankedMarkupRule<'r>; 8]>;
        type OrdinalBucket = SmallVec<[u32; DIRECTIVE_INLINE_CAPACITY]>;
        assert_eq!(size_of::<OrdinalBucket>(), size_of::<OriginalBucket<'_>>());
        assert_eq!(
            align_of::<OrdinalBucket>(),
            align_of::<OriginalBucket<'_>>()
        );
        assert_eq!(
            size_of::<MarkupRules<'_>>(),
            size_of::<OriginalLayout<'_>>()
        );
        assert_eq!(
            align_of::<MarkupRules<'_>>(),
            align_of::<OriginalLayout<'_>>()
        );
        println!(
            "markup-rules-layout: batch={} original={} bucket={} original_bucket={} alignment={} inline_directives={}",
            size_of::<MarkupRules<'_>>(),
            size_of::<OriginalLayout<'_>>(),
            size_of::<OrdinalBucket>(),
            size_of::<OriginalBucket<'_>>(),
            align_of::<MarkupRules<'_>>(),
            DIRECTIVE_INLINE_CAPACITY,
        );
    }
}
