#[cfg(test)]
mod tests {
    use std::cell::RefCell;

    use crate::context::{CallbackSite, LintContext};
    use crate::ir::TemplateSyntax;
    use crate::markup::{
        MarkupContext, MarkupDirective, MarkupDocument, MarkupElement, MarkupRule, MarkupRules,
        MarkupTraversal, RankedMarkupRule,
    };
    use vize_l0::Allocator;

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
                let batch = MarkupRules::new(&entries);
                let mut lint = LintContext::new(&arena, source, "DirectiveOrder.vue");
                if record_order {
                    lint.enable_callback_order();
                    for (start, _) in ranges {
                        lint.record_callback_site(CallbackSite::Directive(element_start, start));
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
