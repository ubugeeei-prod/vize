//! The shipped formatter's source-bound tag contract, independent of layout.

use vize_l1::markup::VueDirectives;
use vize_l1::markup::htmlish::format::{closing_tag, visit_opening_tag};

#[test]
fn opening_tags_deliver_original_names_values_and_physical_ends() {
    for (source, name, attributes, self_closing) in [
        ("<div>", "div", vec![], false),
        ("<Comp.Name />", "Comp.Name", vec![], true),
        (
            "<1:_x a='日本' disabled>",
            "1:_x",
            vec![("a", Some("日本")), ("disabled", None)],
            false,
        ),
        (
            "<div a = \"&amp;\" b=plain/>",
            "div",
            vec![("a", Some("&amp;")), ("b", Some("plain"))],
            true,
        ),
        (
            "<div a=\"\" b='' c=>",
            "div",
            vec![("a", Some("")), ("b", Some("")), ("c", Some(""))],
            false,
        ),
        (
            "<div a=one/two>",
            "div",
            vec![("a", Some("one")), ("two", None)],
            true,
        ),
        (
            "<div a\u{c}b=x>",
            "div",
            vec![("a\u{c}b", Some("x"))],
            false,
        ),
        ("<div a='open", "div", vec![("a", Some("open"))], false),
        ("<div = = a=last", "div", vec![("a", Some("last"))], false),
    ] {
        let mut observed = vec![];
        let tag = visit_opening_tag(source, 0, &VueDirectives, |attribute| {
            observed.push((attribute.name, attribute.value));
        })
        .unwrap();
        assert_eq!(tag.name, name, "{source}");
        assert_eq!(observed, attributes, "{source}");
        assert_eq!(tag.self_closing, self_closing, "{source}");
        assert_eq!(tag.end, source.len(), "{source}");
    }
}

#[test]
fn dynamic_arguments_keep_nested_quotes_arrows_and_modifiers_in_the_name() {
    let source =
        "before <Comp :[items.map(x=>x['key']).join('.')].prop='value' @更新.once=run>after";
    let mut observed = vec![];
    let tag = visit_opening_tag(source, "before ".len(), &VueDirectives, |attribute| {
        observed.push((attribute.name, attribute.value));
    })
    .unwrap();
    assert_eq!(tag.name, "Comp");
    assert_eq!(
        observed,
        [
            (":[items.map(x=>x['key']).join('.')].prop", Some("value")),
            ("@更新.once", Some("run")),
        ]
    );
    assert_eq!(&source[tag.end..], "after");
}

#[test]
fn closing_tags_retain_the_formatter_recovery_without_allocating_names() {
    for (source, name) in [
        ("</div>", "div"),
        ("</Comp.Name ignored='value'>", "Comp.Name"),
        ("</1:_x", "1:_x"),
        ("</div/>", "div"),
        ("</div 日本>", "div"),
    ] {
        let tag = closing_tag(source, 0).unwrap();
        assert_eq!(tag.name, name);
        assert_eq!(tag.end, source.len());
        assert_eq!(tag.name.as_ptr(), source[2..].as_ptr());
    }
}

#[test]
fn invalid_openers_and_outside_offsets_are_not_minted_as_tags() {
    for source in ["", "<", "<!comment", "<日本>", "< div>", "</div>"] {
        let mut delivered = false;
        assert!(visit_opening_tag(source, 0, &VueDirectives, |_| delivered = true).is_none());
        assert!(!delivered);
    }
    for source in ["", "</", "</>", "</ div>", "</日本>"] {
        assert!(closing_tag(source, 0).is_none());
    }
    assert!(closing_tag("</x>", usize::MAX).is_none());
    assert!(visit_opening_tag("<x>", usize::MAX, &VueDirectives, |_| {}).is_none());
}
