//! Completed header receipts agree with the unchanged normal walk and parser.

use super::{HeaderInner, attr_span};
use crate::context::LintContext;
use crate::ir::{ByteRange, TemplateSyntax};
use crate::markup::l2::surface::SurfaceDirective;
use crate::markup::{L2Markup, LintInput, MarkupDocument};
use vize_l0::Allocator;
use vize_l1::markup::SurfaceChild;

fn original_findings(document: &MarkupDocument<'_>) -> Vec<ByteRange> {
    let mut ranges = Vec::new();
    // This is the original complete directive projection, not the candidate's
    // boolean predicates or its completed-index branch.
    document.walk_lint_headers(&mut |header| {
        let HeaderInner::Surface {
            element,
            source,
            frozen,
        } = header.inner
        else {
            panic!("the fixture is a genuine normal L1 tree");
        };
        if element.tag() != "template"
            || (!frozen
                && element.open.attrs.iter().any(|attr| {
                    SurfaceDirective::parse(attr.name.text).is_some_and(|dir| dir.name == "for")
                }))
        {
            return;
        }
        for attr in &element.open.attrs {
            let bound = !frozen
                && SurfaceDirective::parse(attr.name.text).is_some_and(|dir| {
                    dir.name == "bind" && dir.arg_static && dir.arg == Some("key")
                });
            if attr.name.text == "key" || bound {
                let span = attr_span(source, attr);
                ranges.push(ByteRange::new(span.start, span.end));
            }
        }
    });
    ranges
}

fn siblings_ptr(found: Option<(&[SurfaceChild<'_>], bool)>) -> Option<(*const (), usize, bool)> {
    found.map(|(children, pre)| (children.as_ptr().cast(), children.len(), pre))
}

#[test]
fn completed_headers_match_the_original_walk_and_full_directive_projection() {
    let mut ignored = 0;
    let mut verbatim = 0;
    let mut frozen_headers = 0;
    for source in [
        "<main><template key='雪' :key='a' .key='b'/><template :[key]='c'/></main>",
        "<template v-for='x in xs' key='a'/><template v-for.[ key='b'/><template :key..='c'/>",
        "<section v-pre><template key='a' :key='b'/><template v-for='x' key='c'/></section>",
        "<template><template v-pre key='a' :key='b'><template key='c'/></template></template>",
        "<p><div><template :key='x'/></div></p><template key='y'/>",
        "<table><tr><td><template key='a'/></td></tr><div><template key='b'/></div></table>",
        "<form><form v-pre><template key='a' :key='b'></template></form><template key='c'></template></form>",
        "<div><template key='a' :key=><span></div></span><template .key='b'/>",
        "<!-- 日本語😀 --><template key='a' key='b' :key.prop='c' v-bind:[key]='d'/>",
        "",
        "plain text &amp; {{ value }}",
    ] {
        for in_dom in [false, true] {
            let arena = Allocator::new();
            let input = if in_dom {
                LintInput::lower_in_dom(&arena, source)
            } else {
                LintInput::lower(&arena, source)
            };
            let mut pending = vec![input.surface().children.as_slice()];
            while let Some(children) = pending.pop() {
                for child in children {
                    if let SurfaceChild::Element(element) = child {
                        ignored += usize::from(element.open.is_ignored_start());
                        verbatim += usize::from(element.open.is_verbatim());
                        pending.push(&element.children);
                    }
                }
            }
            let ordinary = input.markup();
            let indexed = input.markup_with_lint_headers();
            let original = MarkupDocument::from_l2(&ordinary, TemplateSyntax::Vue);
            let document = MarkupDocument::from_l2(&indexed, TemplateSyntax::Vue);
            assert!(ordinary.completed_lint_headers().is_none());
            if source.starts_with("<main>") && !in_dom {
                assert!(
                    indexed.completed_lint_headers().is_some(),
                    "the indexed arm is exercised"
                );
            }
            let mut expected_headers = Vec::new();
            original.walk_lint_headers(&mut |header| {
                let HeaderInner::Surface {
                    element, frozen, ..
                } = header.inner
                else {
                    unreachable!();
                };
                expected_headers.push((std::ptr::from_ref(element), frozen));
            });
            frozen_headers += expected_headers
                .iter()
                .filter(|(_, frozen)| *frozen)
                .count();
            if let Some(entries) = indexed.completed_lint_headers() {
                let headers: Vec<_> = entries
                    .iter()
                    .filter_map(|entry| {
                        entry
                            .lint_header_frozen()
                            .map(|frozen| (std::ptr::from_ref(entry.element), frozen))
                    })
                    .collect();
                assert_eq!(headers, expected_headers, "{source:?} DOM={in_dom}");
            }
            // The ordinary facade's public element, sibling and authored-pre
            // answers retain their original authority at every byte offset.
            for start in 0..=source.len() as u32 + 1 {
                assert_eq!(
                    ordinary.surface_element_at(start).map(std::ptr::from_ref),
                    indexed.surface_element_at(start).map(std::ptr::from_ref)
                );
                assert_eq!(
                    siblings_ptr(ordinary.surface_siblings_at(start)),
                    siblings_ptr(indexed.surface_siblings_at(start))
                );
                assert_eq!(ordinary.frozen_at(start), indexed.frozen_at(start));
            }
            let mut lint = LintContext::new(&arena, source, "Headers.vue");
            let mut actual = Vec::new();
            document.walk_template_keys(&mut lint, &mut |_, range| actual.push(range));
            let expected = original_findings(&original);
            if source.starts_with("<main>") && !in_dom {
                assert_eq!(expected.len(), 3, "independent positive range witness");
            }
            assert_eq!(actual, expected, "{source:?} DOM={in_dom}");
        }
    }
    assert!(
        ignored > 0,
        "the DOM repeated-form fixture reaches ignored-start policy"
    );
    assert!(
        frozen_headers > 0,
        "the unchanged normal header query observes authored v-pre scopes"
    );
    // LintInput uses ordinary NamespaceSink projection, whose documented
    // contract does not activate native v-pre lexical suppression.
    assert_eq!(
        verbatim, 0,
        "ordinary source factory is not a native component witness"
    );
}

#[test]
fn refused_nonpartition_falls_back_to_the_complete_original_query_without_prefix_emission() {
    let arena = Allocator::new();
    let source = "<template key='first'/><template :key='second'/><template key='third'/>";
    let input = LintInput::lower(&arena, source);
    let (mut surface, errors) = vize_l1::markup::parse(&arena, source);
    assert!(errors.is_empty());
    surface.children.swap(1, 2);
    let ordinary = L2Markup::from_lowered(input.lowered(), &surface);
    let indexed = L2Markup::from_lowered_with_lint_headers(input.lowered(), &surface);
    assert!(
        indexed.completed_lint_headers().is_none(),
        "valid prefix then refused source order"
    );
    let original = MarkupDocument::from_l2(&ordinary, TemplateSyntax::Vue);
    let document = MarkupDocument::from_l2(&indexed, TemplateSyntax::Vue);
    let expected = original_findings(&original);
    assert_eq!(expected.len(), 3);
    let mut lint = LintContext::new(&arena, source, "Refused.vue");
    let mut actual = Vec::new();
    document.walk_template_keys(&mut lint, &mut |_, range| actual.push(range));
    assert_eq!(
        actual, expected,
        "complete fallback retains exactly one finding per attribute in original walk order"
    );
}

#[test]
fn native_component_verbatim_facts_match_the_unchanged_normal_header_query() {
    let arena = Allocator::new();
    let source = "<section v-pre><template key='one' :key='two'/><div><template key='three'/></div></section>";
    let input = LintInput::lower(&arena, source);
    // This separate actual owner enables lexical v-pre policy. Using its raw
    // tree here proves this query only, and grants no product-route admission.
    let parsed = vize_l1::markup::parse_component(&arena, source).expect("native component");
    assert!(parsed.errors.is_empty());
    assert!(parsed.unsupported.is_empty());
    let ordinary = L2Markup::from_lowered(input.lowered(), &parsed.tree);
    let indexed = L2Markup::from_lowered_with_lint_headers(input.lowered(), &parsed.tree);
    let entries = indexed
        .completed_lint_headers()
        .expect("complete native header receipt");
    assert!(
        entries
            .iter()
            .any(|entry| entry.element.open.is_verbatim()
                && entry.lint_header_frozen() == Some(true))
    );
    let original = MarkupDocument::from_l2(&ordinary, TemplateSyntax::Vue);
    let document = MarkupDocument::from_l2(&indexed, TemplateSyntax::Vue);
    let mut expected_headers = Vec::new();
    original.walk_lint_headers(&mut |header| {
        let HeaderInner::Surface {
            element, frozen, ..
        } = header.inner
        else {
            unreachable!()
        };
        expected_headers.push((std::ptr::from_ref(element), frozen));
    });
    let actual_headers: Vec<_> = entries
        .iter()
        .filter_map(|entry| {
            entry
                .lint_header_frozen()
                .map(|frozen| (std::ptr::from_ref(entry.element), frozen))
        })
        .collect();
    assert_eq!(actual_headers, expected_headers);
    let expected = original_findings(&original);
    assert_eq!(
        expected.len(),
        2,
        "frozen literal keys remain, the bound spelling is literal"
    );
    let mut lint = LintContext::new(&arena, source, "Native.vue");
    let mut actual = Vec::new();
    document.walk_template_keys(&mut lint, &mut |_, range| actual.push(range));
    assert_eq!(actual, expected);
}
