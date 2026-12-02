use super::MarkupDocumentVisitor;
use crate::{
    context::LintContext,
    ir::{ByteRange, TemplateSyntax},
    markup::{
        L2Markup, MarkupBranch, MarkupContext, MarkupDocument, MarkupElement, MarkupNode,
        MarkupRule, MarkupTraversal,
    },
};
use std::cell::RefCell;
use vize_l0::{Allocator, Span, Vec};
use vize_l2::{
    artifact::Builder,
    expr::{ExprRef, JsExpr},
    op::Namespace,
};

#[derive(Default)]
struct Probe(RefCell<std::vec::Vec<(&'static str, ByteRange)>>);

impl MarkupRule for Probe {
    fn name(&self) -> &'static str {
        "test/render-expression"
    }
    fn enter_element<'a>(&self, _: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        self.0.borrow_mut().push(("element", element.range()));
    }
    fn enter_interpolation(&self, _: &mut MarkupContext<'_, '_>, range: ByteRange) {
        self.0.borrow_mut().push(("dynamic", range));
    }
}

fn at(source: &str, text: &str) -> Span {
    let start = source.find(text).unwrap() as u32;
    Span::new(start, start + text.len() as u32)
}

#[test]
fn lazy_regions_are_visited_without_inventing_branch_exclusivity_or_static_children() {
    let arena = Allocator::default();
    let source = "<div>{f(<a/>, <b/>)}</div>";
    let host_span = at(source, "f(<a/>, <b/>)");
    let host = ExprRef::Js(JsExpr::parse_render_in(&arena, "f(<a/>, <b/>)", host_span).unwrap());
    let mut builder = Builder::new(&arena, source).unwrap();
    builder
        .element(
            "div",
            Namespace::Html,
            Vec::new_in(&&arena),
            Span::new(0, source.len() as u32),
            |children, _| {
                children
                    .render_expr(host, host_span, |regions, _| {
                        for tag in ["a", "b"] {
                            let span = at(source, if tag == "a" { "<a/>" } else { "<b/>" });
                            regions
                                .region(span, |children, _| {
                                    children
                                        .element(
                                            tag,
                                            Namespace::Html,
                                            Vec::new_in(&&arena),
                                            span,
                                            |_, _| {},
                                        )
                                        .unwrap();
                                })
                                .unwrap();
                        }
                    })
                    .unwrap();
            },
        )
        .unwrap();
    let artifact = builder.finish().unwrap();
    let markup = L2Markup::from_artifact(&artifact);
    let document = MarkupDocument::from_l2(&markup, TemplateSyntax::Vue);
    let mut elements = std::vec::Vec::new();
    document.walk_elements(&mut |element| elements.push(element));
    assert_eq!(
        elements
            .iter()
            .map(|element| element.tag())
            .collect::<std::vec::Vec<_>>(),
        ["div", "a", "b"]
    );
    let mut children = std::vec::Vec::new();
    elements[0].walk_children(&mut |node| children.push(node));
    assert!(
        matches!(children.as_slice(), [MarkupNode::Interpolation(range)] if *range == ByteRange::new(host_span.start, host_span.end))
    );
    let mut paths = std::vec::Vec::new();
    document.walk_branched_elements(&mut |_, path| paths.push(path.to_vec()));
    assert!(MarkupBranch::can_coexist(&paths[1], &paths[2]));
    assert!(paths.iter().all(|path| path.is_empty()));
    let probe = Probe::default();
    let mut lint = LintContext::new(&arena, source, "host.tsx");
    let mut context = MarkupContext::new(&mut lint, &document);
    MarkupDocumentVisitor::new(&probe, &mut context, MarkupTraversal::Full).run(&document);
    assert_eq!(
        probe
            .0
            .borrow()
            .iter()
            .map(|(kind, _)| *kind)
            .collect::<std::vec::Vec<_>>(),
        ["element", "dynamic", "element", "element"]
    );
}

#[test]
fn retained_slots_are_dynamic_facades_and_owned_regions_do_not_invent_branch_choices() {
    for (expression, object, nested) in [
        ("() => value", false, false),
        ("{ get head() { return value; } }", true, false),
        ("() => flag ? <a/> : <b/>", false, true),
        ("{ head: () => <a/>, other: () => <b/> }", true, true),
    ] {
        let arena = Allocator::default();
        let source = vize_l0::cstr!("<div>{{{expression}}}</div>");
        let whole = Span::new(0, source.len() as u32);
        let host_span = at(&source, expression);
        let host = ExprRef::Js(JsExpr::parse_render_in(&arena, expression, host_span).unwrap());
        let mut builder = Builder::new(&arena, &source).unwrap();
        builder
            .element(
                "div",
                Namespace::Html,
                Vec::new_in(&&arena),
                whole,
                |children, _| {
                    let roots = |regions: &mut vize_l2::artifact::RenderExprBuilder<'_, '_>, _| {
                        if nested {
                            for tag in ["a", "b"] {
                                let span = at(&source, if tag == "a" { "<a/>" } else { "<b/>" });
                                regions
                                    .region(span, |children, _| {
                                        children
                                            .element(
                                                tag,
                                                Namespace::Html,
                                                Vec::new_in(&&arena),
                                                span,
                                                |_, _| {},
                                            )
                                            .unwrap();
                                    })
                                    .unwrap();
                            }
                        }
                    };
                    if object {
                        children
                            .slot_object_properties(host, host_span, roots)
                            .unwrap();
                    } else {
                        children.default_slot_value(host, host_span, roots).unwrap();
                    }
                },
            )
            .unwrap();
        let tree = builder.finish().unwrap();
        let markup = L2Markup::from_artifact(&tree);
        let document = MarkupDocument::from_l2(&markup, TemplateSyntax::Vue);
        let mut elements = std::vec::Vec::new();
        document.walk_elements(&mut |element| elements.push(element));
        assert_eq!(
            elements
                .iter()
                .map(|element| element.tag())
                .collect::<std::vec::Vec<_>>(),
            if nested {
                vec!["div", "a", "b"]
            } else {
                vec!["div"]
            }
        );
        let mut children = std::vec::Vec::new();
        elements
            .first()
            .unwrap()
            .walk_children(&mut |node| children.push(node));
        assert!(
            matches!(children.as_slice(), [MarkupNode::Interpolation(range)] if *range == ByteRange::new(host_span.start, host_span.end))
        );
        let mut paths = std::vec::Vec::new();
        document.walk_branched_elements(&mut |_, path| paths.push(path.to_vec()));
        assert!(paths.iter().all(|path| path.is_empty()));
        if nested {
            assert!(MarkupBranch::can_coexist(
                paths.get(1).unwrap(),
                paths.get(2).unwrap()
            ));
        }
        let probe = Probe::default();
        let mut lint = LintContext::new(&arena, &source, "slots.tsx");
        let mut context = MarkupContext::new(&mut lint, &document);
        MarkupDocumentVisitor::new(&probe, &mut context, MarkupTraversal::Full).run(&document);
        assert_eq!(
            probe
                .0
                .borrow()
                .iter()
                .map(|(kind, _)| *kind)
                .collect::<std::vec::Vec<_>>(),
            if nested {
                vec!["element", "dynamic", "element", "element"]
            } else {
                vec!["element", "dynamic"]
            }
        );
    }
}
