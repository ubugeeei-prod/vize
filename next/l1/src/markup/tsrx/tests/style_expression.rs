use super::*;

#[test]
fn style_expression_start_skips_only_spaces_tabs_and_line_terminators() {
    let fixture =
        include_str!("../../../../../../tests/_fixtures/tsrx/syntax-style-expression.tsrx");
    for source in [
        fixture,
        "const view = <style> \t\r\n{css}</style>;",
        "const view = <style>\u{2029}{css}</style>;",
    ] {
        let allocator = Allocator::new();
        let module = clean(&allocator, source);
        let Node::Element(style) = &only_region(&module).node else {
            panic!("expected a style element");
        };
        assert_eq!(style.raw_text, None, "{source}");
        let [Child::Text(_), Child::Expression(child)] = style.children.as_slice() else {
            panic!("expected a style expression after whitespace");
        };
        assert_eq!(text(source, child.span), "{css}");
    }

    let allocator = Allocator::new();
    let source = "const view = <style>\u{c}{css}</style>;";
    let module = clean(&allocator, source);
    let Node::Element(style) = &only_region(&module).node else {
        panic!("expected a style element");
    };
    assert_eq!(text(source, style.raw_text.unwrap()), "\u{c}{css}");
}
