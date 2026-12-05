//! Direct and ranked dispatch share the public requirement packet.

use std::cell::Cell;

use super::{MarkupRule, MarkupRuleRequirements, MarkupTraversal};
use crate::ir::TemplateSyntax;
use crate::markup::{MarkupContext, MarkupDocument, MarkupRules, RankedMarkupRule};
use crate::{LintContext, LintDiagnostic};
use vize_atelier_jsx::JsxLang;
use vize_l0::Allocator;

struct PacketOnly {
    element: bool,
    listener: bool,
    calls: Cell<usize>,
    traversal_reads: Cell<usize>,
    packet_reads: Cell<usize>,
}

impl MarkupRule for PacketOnly {
    fn name(&self) -> &'static str {
        "test/packet-only"
    }

    fn requires_original_element_syntax(&self) -> bool {
        panic!("the explicit packet replaces individual getters")
    }

    fn traversal(&self) -> MarkupTraversal {
        self.traversal_reads.set(self.traversal_reads.get() + 1);
        MarkupTraversal::Full
    }

    fn requires_original_listener_syntax(&self) -> bool {
        panic!("the explicit packet replaces individual getters")
    }

    fn markup_requirements(&self, _: MarkupTraversal) -> MarkupRuleRequirements {
        self.packet_reads.set(self.packet_reads.get() + 1);
        MarkupRuleRequirements {
            original_element_syntax: self.element,
            original_listener_syntax: self.listener,
            original_jsx_template_phase: false,
            source_headers_only: false,
            ordered_source_headers: false,
        }
    }

    fn enter_document(&self, _: &mut MarkupContext<'_, '_>, _: &MarkupDocument) {
        self.calls.set(self.calls.get() + 1);
    }
}

fn dispatch<'a>(
    arena: &'a Allocator,
    source: &'a str,
    document: &MarkupDocument<'a>,
    rule: &PacketOnly,
    ranked: bool,
) -> Vec<LintDiagnostic> {
    let mut lint = LintContext::new(arena, source, "Packet.tsx");
    let mut context = MarkupContext::new(&mut lint, document);
    if ranked {
        let entries = [RankedMarkupRule::new(0, rule)];
        document.visit_with(&MarkupRules::new(&entries), &mut context);
    } else {
        document.visit_with(rule, &mut context);
    }
    lint.into_diagnostics()
}

#[test]
fn packet_only_requirements_refuse_unqualified_l2_identically_on_direct_and_ranked_routes() {
    let arena = Allocator::new();
    let source = "const View = () => <button onClick={handler}/>;";
    let lowered = vize_atelier_jsx::lower_source(&arena, arena.as_oxc(), source, JsxLang::Tsx);
    assert!(lowered.diagnostics.is_empty());
    let markup =
        crate::markup::L2Markup::from_projected_root(lowered.roots[0].l2.as_ref().unwrap());
    let document = MarkupDocument::from_l2(&markup, TemplateSyntax::Vue);
    for (element, listener) in [(true, false), (false, true), (false, false)] {
        for ranked in [false, true] {
            let rule = PacketOnly {
                element,
                listener,
                calls: Cell::new(0),
                traversal_reads: Cell::new(0),
                packet_reads: Cell::new(0),
            };
            let diagnostics = dispatch(&arena, source, &document, &rule, ranked);
            assert_eq!(rule.traversal_reads.get(), 1);
            assert_eq!(rule.packet_reads.get(), 1);
            if element || listener {
                assert_eq!(rule.calls.get(), 0);
                assert_eq!(diagnostics.len(), 1);
                assert_eq!(diagnostics[0].rule_name, "parser/jsx");
                assert_eq!((diagnostics[0].start, diagnostics[0].end), (0, 0));
            } else {
                assert_eq!(rule.calls.get(), 1);
                assert!(diagnostics.is_empty());
            }
        }
    }
}

#[test]
fn packet_only_requirements_keep_genuine_template_callbacks_on_both_routes() {
    let arena = Allocator::new();
    let source = "<button @click=\"handler\"></button>";
    let (root, errors) = vize_armature::Parser::new(&arena, source).parse();
    assert!(errors.is_empty(), "{errors:?}");
    let document = MarkupDocument::new(&root, TemplateSyntax::Vue);
    for (element, listener) in [(true, false), (false, true)] {
        for ranked in [false, true] {
            let rule = PacketOnly {
                element,
                listener,
                calls: Cell::new(0),
                traversal_reads: Cell::new(0),
                packet_reads: Cell::new(0),
            };
            assert!(dispatch(&arena, source, &document, &rule, ranked).is_empty());
            assert_eq!(rule.calls.get(), 1);
            assert_eq!(rule.traversal_reads.get(), 1);
            assert_eq!(rule.packet_reads.get(), 1);
        }
    }
}
