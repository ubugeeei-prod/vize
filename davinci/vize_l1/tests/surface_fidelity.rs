//! TS-19 — L1 byte fidelity, the plain (default-lane) suite.
//!
//! `render(parse(src)) == src` as **bytes** over the committed battery —
//! well-formed and malformed, the `Unexpected`/`Missing` paths included —
//! plus every prefix and suffix truncation of every fixture (the cheap
//! deterministic EOF-recovery hammer), with the typed-hole census pinned
//! exactly per fixture. Exact-equality oracles only (assurance §4).

#![expect(
    clippy::indexing_slicing,
    clippy::panic,
    clippy::string_slice,
    reason = "tests assert by panicking"
)]

use davinci_test_support::surface_fixture as common;
use vize_l0::ErrorCode;
use vize_l0::{Allocator, String};
use vize_l1::markup::{
    ElementClose, HoleCounts, SurfaceChild, SurfaceParseOptions, SurfaceTree, check_fidelity,
    hole_counts, parse, parse_in_dom_with_authored_diagnostics, parse_with_authored_diagnostics,
    parse_with_options, render,
};

fn rendered(tree: &SurfaceTree<'_>) -> String {
    let mut out = String::default();
    render(tree, &mut |piece| out.push_str(piece));
    out
}

/// The tree the HTML parser builds (Vapor); a Vue template keeps the authored one.
fn parse_html<'a>(allocator: &'a Allocator, source: &'a str) -> SurfaceTree<'a> {
    let options = SurfaceParseOptions {
        html_tree_construction: true,
        ..SurfaceParseOptions::default()
    };
    parse_with_options(allocator, source, options).0
}

fn assert_fidelity(source: &str, context: &str) {
    let allocator = Allocator::new();
    let (tree, _errors) = parse(&allocator, source);
    let out = rendered(&tree);
    assert_eq!(out.as_str(), source, "render(parse(src)) != src: {context}");
    assert_eq!(check_fidelity(&tree), Ok(()), "fidelity check: {context}");
}

#[test]
fn ts19_battery_round_trips_with_pinned_holes() {
    // Exact-pinned scope: a battery change must move these deliberately.
    assert_eq!(common::WELL_FORMED.len(), 16);
    assert_eq!(common::MALFORMED.len(), 26);
    for fixture in common::WELL_FORMED.iter().chain(common::MALFORMED) {
        let allocator = Allocator::new();
        let (tree, _errors) = parse(&allocator, fixture.source);
        let out = rendered(&tree);
        assert_eq!(out.as_str(), fixture.source, "fidelity: {}", fixture.name);
        let expected = HoleCounts {
            missing_tokens: fixture.missing_tokens,
            missing_close_tags: fixture.missing_close_tags,
            unexpected_nodes: fixture.unexpected_nodes,
        };
        assert_eq!(
            hole_counts(&tree),
            expected,
            "hole census: {}",
            fixture.name
        );
    }
}

#[test]
fn ts19_truncations_round_trip() {
    for fixture in common::WELL_FORMED.iter().chain(common::MALFORMED) {
        let src = fixture.source;
        for (idx, _) in src.char_indices() {
            assert_fidelity(&src[..idx], fixture.name);
            assert_fidelity(&src[idx..], fixture.name);
        }
        assert_fidelity(src, fixture.name);
    }
}

#[test]
fn eof_in_tag_holes_are_typed() {
    let allocator = Allocator::new();
    let (tree, errors) = parse(&allocator, "<div");
    assert_eq!(tree.children.len(), 1);
    let SurfaceChild::Element(element) = &tree.children[0] else {
        panic!("`<div` parses to one element");
    };
    assert_eq!(element.tag(), "div");
    assert!(element.open.gt.is_missing());
    assert!(matches!(element.close, ElementClose::Missing));
    assert_eq!(errors.len(), 1);
    assert!(matches!(errors[0].code, ErrorCode::EofInTag));
}

#[test]
fn structural_diagnostics_are_an_explicit_product_opt_in() {
    let allocator = Allocator::new();
    let (_, ordinary) = parse(&allocator, "<div");
    assert_eq!(ordinary.len(), 1);
    assert!(matches!(ordinary[0].code, ErrorCode::EofInTag));

    let (_, _, complete) = parse_with_authored_diagnostics(&allocator, "<div");
    assert_eq!(complete.len(), 2);
    assert!(matches!(complete[0].code, ErrorCode::EofInTag));
    assert!(matches!(complete[1].code, ErrorCode::MissingEndTag));
}

#[test]
fn only_an_in_dom_template_is_fostered() {
    // Vue builds a template as written; a browser parsing in-DOM HTML moves
    // content a table cannot hold before it.
    let allocator = Allocator::new();
    let foster = "Foster parenting moved this element before the nearest open table.";
    for source in [
        "<table><div>x</div></table>",
        "<table class=\"table\"><draggable tag=\"tbody\"><tr><td>1</td></tr></draggable></table>",
    ] {
        let (_, _, template) = parse_with_authored_diagnostics(&allocator, source);
        let (_, _, in_dom) = parse_in_dom_with_authored_diagnostics(&allocator, source);
        let messages = |errors: &[vize_l1::markup::SurfaceError]| {
            errors
                .iter()
                .map(|error| error.message(source))
                .collect::<Vec<String>>()
        };
        assert_eq!(messages(&template), Vec::<String>::new(), "{source}");
        assert_eq!(messages(&in_dom), [foster], "{source}");
    }
}

fn shape(children: &[SurfaceChild<'_>]) -> String {
    let mut out = String::default();
    for child in children {
        if let SurfaceChild::Element(element) = child {
            if !out.is_empty() {
                out.push_str(" ");
            }
            out.push_str(element.tag());
            let inner = shape(&element.children);
            if !inner.is_empty() {
                out.push_str("(");
                out.push_str(inner.as_str());
                out.push_str(")");
            }
        }
    }
    out
}

#[test]
fn a_vue_template_keeps_its_authored_structure() {
    // Vue builds a template as written. Only a browser parsing in-DOM HTML
    // implies end tags, ignores a nested form and runs the adoption agency.
    let allocator = Allocator::new();
    let ignored = "HTML tree construction ignored this start tag because an equivalent element is already open.";
    let adoption =
        "Misnested formatting end tag was repaired using the adoption agency recovery path.";
    let invalid = "Invalid end tag.";
    type StructureCase<'a> = (&'a str, &'a str, &'a [&'a str], &'a str, &'a [&'a str]);
    let cases: [StructureCase<'_>; 4] = [
        (
            "<p><ul><li>x</li></ul></p>",
            "p(ul(li))",
            &[],
            "p ul(li)",
            &[invalid],
        ),
        (
            "<form @submit=\"a\"><form @submit=\"b\"><input></form></form>",
            "form(form(input))",
            &[],
            "form(form(input))",
            &[ignored, invalid],
        ),
        // Vue also reports the `<p>` left open; L1 leaves optional end tags to
        // `vue/html-end-tags`.
        (
            "<div><b><p>x</b></p></div>",
            "div(b(p))",
            &[invalid],
            "div(b(p))",
            &[adoption, invalid],
        ),
        (
            "<div><a href=\"#a\"><a href=\"#b\">x</a></a></div>",
            "div(a(a))",
            &[],
            "div(a a)",
            &[],
        ),
    ];
    let messages = |source: &str, errors: &[vize_l1::markup::SurfaceError]| {
        errors
            .iter()
            .map(|error| error.message(source))
            .collect::<Vec<String>>()
    };
    for (source, template_shape, template_messages, in_dom_shape, in_dom_messages) in cases {
        let (template, _, template_errors) = parse_with_authored_diagnostics(&allocator, source);
        let (in_dom, _, in_dom_errors) = parse_in_dom_with_authored_diagnostics(&allocator, source);
        assert_eq!(
            shape(&template.children).as_str(),
            template_shape,
            "{source}"
        );
        assert_eq!(
            messages(source, &template_errors),
            template_messages,
            "{source}"
        );
        assert_eq!(shape(&in_dom.children).as_str(), in_dom_shape, "{source}");
        assert_eq!(
            messages(source, &in_dom_errors),
            in_dom_messages,
            "{source}"
        );
    }
}

#[test]
fn an_interactive_element_without_an_end_tag_is_missing_one() {
    let allocator = Allocator::new();
    for source in [
        "<div><button type=\"button\"><span>one</span><button type=\"button\">two</button></div>",
        "<div><a href=\"/one\"><span>one</span><a href=\"/two\">two</a></div>",
        "<button><button>x</button></button>",
    ] {
        let (_, _, errors) = parse_with_authored_diagnostics(&allocator, source);
        let missing = errors
            .iter()
            .filter(|error| matches!(error.code, ErrorCode::MissingEndTag))
            .count();
        let expect = usize::from(!source.ends_with("</button></button>"));
        assert_eq!(missing, expect, "{source}: {errors:?}");
    }
}

#[test]
fn stray_close_tag_is_a_verbatim_unexpected_node() {
    let allocator = Allocator::new();
    let (tree, _errors) = parse(&allocator, "</div>");
    assert_eq!(tree.children.len(), 1);
    let SurfaceChild::Unexpected(token) = &tree.children[0] else {
        panic!("a stray end tag is an Unexpected hole");
    };
    assert_eq!(token.text, "</div>");
    assert!(!token.is_missing());
}

#[test]
fn unterminated_quote_is_a_missing_token() {
    let allocator = Allocator::new();
    let (tree, _errors) = parse(&allocator, "<div a=\"x");
    let SurfaceChild::Element(element) = &tree.children[0] else {
        panic!("one element");
    };
    assert_eq!(element.open.attrs.len(), 1);
    let attr = &element.open.attrs[0];
    assert_eq!(attr.name.text, "a");
    assert_eq!(attr.eq.as_ref().map(|token| token.text), Some("="));
    let value = attr.value.as_ref().expect("the value exists");
    assert_eq!(
        value.open_quote.as_ref().map(|token| token.text),
        Some("\"")
    );
    assert_eq!(value.content.text, "x");
    let close_quote = value.close_quote.as_ref().expect("modelled, as a hole");
    assert!(close_quote.is_missing());
}

#[test]
fn self_closing_and_void_elements_expect_no_close() {
    let allocator = Allocator::new();
    let (tree, _errors) = parse(&allocator, "<br /><img src=\"x\">t");
    assert_eq!(tree.children.len(), 3);
    let SurfaceChild::Element(br) = &tree.children[0] else {
        panic!("children[0] is <br />");
    };
    assert_eq!(br.open.slash.as_ref().map(|token| token.text), Some("/"));
    assert!(matches!(br.close, ElementClose::NotExpected));
    let SurfaceChild::Element(img) = &tree.children[1] else {
        panic!("children[1] is <img>");
    };
    assert!(img.open.slash.is_none());
    assert!(matches!(img.close, ElementClose::NotExpected));
    assert!(matches!(&tree.children[2], SurfaceChild::Text(_)));
}

#[test]
fn nested_interactive_content_keeps_fidelity_without_missing_close_holes() {
    for source in [
        r#"<div><a href="/"><div><a href="/foo">inner</a></div></a></div>"#,
        "<div><button><div><button>bbb</button></div></button></div>",
    ] {
        let allocator = Allocator::new();
        let (authored, _errors) = parse(&allocator, source);
        assert_eq!(hole_counts(&authored), HoleCounts::default(), "{source}");
        let tree = parse_html(&allocator, source);
        assert_eq!(rendered(&tree), source);
        assert_eq!(check_fidelity(&tree), Ok(()));
        assert_eq!(
            hole_counts(&tree),
            HoleCounts {
                missing_tokens: 0,
                missing_close_tags: 0,
                unexpected_nodes: 2,
            },
            "{source}: the redundant descendant and interactive end tags are kept as surface holes"
        );
    }
}

#[test]
fn direct_nested_interactive_end_tag_closes_live_inner_before_redundant_outer() {
    assert_direct_nested_interactive_close_order("<a><a>x</a></a>", "a", "</a", "</a>");
    assert_direct_nested_interactive_close_order(
        "<button><button>x</button></button>",
        "button",
        "</button",
        "</button>",
    );
}

fn assert_direct_nested_interactive_close_order(
    source: &str,
    tag: &str,
    close_prefix: &str,
    redundant_close: &str,
) {
    let allocator = Allocator::new();
    let (authored, _errors) = parse(&allocator, source);
    assert_eq!(hole_counts(&authored), HoleCounts::default(), "{source}");
    assert_eq!(authored.children.len(), 1, "{source}: nested");
    let tree = parse_html(&allocator, source);
    assert_eq!(rendered(&tree), source);
    assert_eq!(check_fidelity(&tree), Ok(()));
    assert_eq!(
        hole_counts(&tree),
        HoleCounts {
            missing_tokens: 0,
            missing_close_tags: 0,
            unexpected_nodes: 1,
        }
    );
    assert_eq!(tree.children.len(), 3);

    let SurfaceChild::Element(outer) = &tree.children[0] else {
        panic!("{source}: first child is the implicitly closed outer element");
    };
    assert_eq!(outer.tag(), tag);
    assert!(outer.children.is_empty());
    assert!(matches!(outer.close, ElementClose::Implicit));

    let SurfaceChild::Element(inner) = &tree.children[1] else {
        panic!("{source}: second child is the live inner element");
    };
    assert_eq!(inner.tag(), tag);
    assert!(matches!(&inner.children[0], SurfaceChild::Text(text) if text.text == "x"));
    let ElementClose::Present(close) = &inner.close else {
        panic!("{source}: inner element must own the first authored end tag");
    };
    assert_eq!(close.lt_slash_name.text, close_prefix);
    assert_eq!(close.gt.text, ">");

    let SurfaceChild::Unexpected(token) = &tree.children[2] else {
        panic!("{source}: redundant outer end tag is the only Unexpected hole");
    };
    assert_eq!(token.text, redundant_close);
}

#[test]
fn nested_interactive_recovery_stays_in_html_namespace() {
    for source in [
        r#"<A><a href="/foo">inner</a></A>"#,
        "<svg><a><a>x</a></a></svg>",
    ] {
        let allocator = Allocator::new();
        let (tree, _errors) = parse(&allocator, source);
        assert_eq!(rendered(&tree), source);
        assert_eq!(check_fidelity(&tree), Ok(()));
        assert_eq!(
            hole_counts(&tree),
            HoleCounts::default(),
            "{source}: component-like or foreign anchors must keep authored nesting"
        );
    }
}

#[test]
fn interpolation_tokens_are_delimited() {
    let allocator = Allocator::new();
    let (tree, _errors) = parse(&allocator, "a{{ msg }}b");
    assert_eq!(tree.children.len(), 3);
    let SurfaceChild::Interpolation(node) = &tree.children[1] else {
        panic!("children[1] is the interpolation");
    };
    assert_eq!(node.open.text, "{{");
    assert_eq!(node.content.text, " msg ");
    assert_eq!(node.close.text, "}}");
}

#[test]
fn attribute_tokens_split_exactly() {
    let allocator = Allocator::new();
    let (tree, _errors) = parse(&allocator, "<a b=\"1\" c='2' d=3 e>t</a>");
    let SurfaceChild::Element(element) = &tree.children[0] else {
        panic!("one element");
    };
    assert_eq!(element.open.attrs.len(), 4);
    let b = &element.open.attrs[0];
    let b_value = b.value.as_ref().expect("b has a value");
    assert_eq!(b.name.leading, " ");
    assert_eq!(
        b_value.open_quote.as_ref().map(|token| token.text),
        Some("\"")
    );
    assert_eq!(b_value.content.text, "1");
    assert_eq!(
        b_value.close_quote.as_ref().map(|token| token.text),
        Some("\"")
    );
    let c_value = element.open.attrs[1].value.as_ref().expect("c has a value");
    assert_eq!(
        c_value.open_quote.as_ref().map(|token| token.text),
        Some("'")
    );
    let d = &element.open.attrs[2];
    let d_value = d.value.as_ref().expect("d has a value");
    assert_eq!(d.eq.as_ref().map(|token| token.text), Some("="));
    assert!(d_value.open_quote.is_none());
    assert_eq!(d_value.content.text, "3");
    assert!(d_value.close_quote.is_none());
    let e = &element.open.attrs[3];
    assert!(e.eq.is_none());
    assert!(e.value.is_none());
}

#[test]
fn directive_names_stay_raw() {
    let allocator = Allocator::new();
    let (tree, _errors) = parse(&allocator, "<a v-on:click.stop=\"f\" :[key]=\"v\" #s>x</a>");
    let SurfaceChild::Element(element) = &tree.children[0] else {
        panic!("one element");
    };
    assert_eq!(element.open.attrs.len(), 3);
    assert_eq!(element.open.attrs[0].name.text, "v-on:click.stop");
    assert_eq!(element.open.attrs[1].name.text, ":[key]");
    assert_eq!(element.open.attrs[2].name.text, "#s");
}

#[test]
fn in_tag_junk_rides_in_leading_under_a_diagnostic() {
    let allocator = Allocator::new();
    let (tree, errors) = parse(&allocator, "<div / a>x</div>");
    let SurfaceChild::Element(element) = &tree.children[0] else {
        panic!("one element");
    };
    // Hole policy clause 3: the stray `/` is leading, not structure —
    // the element is *not* self-closing and the diagnostic names it.
    assert!(element.open.slash.is_none());
    assert_eq!(element.open.attrs[0].name.leading, " / ");
    assert_eq!(errors.len(), 1);
    assert!(matches!(errors[0].code, ErrorCode::UnexpectedSolidusInTag));
}

#[test]
fn experimental_in_tag_comments_ride_in_leading_without_holes() {
    let source = concat!(
        "<LegacySelect\n",
        "  :options=\"options\"\n",
        "  // @vue-expect-error legacy API\n",
        "  :selected-id=\"selectedId\"\n",
        "/>",
    );
    let allocator = Allocator::new();
    let (tree, errors) = parse_with_options(
        &allocator,
        source,
        SurfaceParseOptions {
            experimental_in_tag_comments: true,
            ..SurfaceParseOptions::default()
        },
    );

    assert!(errors.is_empty());
    assert_eq!(rendered(&tree), source);
    assert_eq!(hole_counts(&tree), HoleCounts::default());
    let SurfaceChild::Element(element) = &tree.children[0] else {
        panic!("one element");
    };
    assert_eq!(element.open.attrs.len(), 2);
    assert_eq!(
        element.open.attrs[1].name.leading,
        "\n  // @vue-expect-error legacy API\n  "
    );
}
