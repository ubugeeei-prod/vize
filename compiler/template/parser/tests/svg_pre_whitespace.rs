//! `pre` preserves formatting only in the HTML namespace.

use vize_ast::{Namespace, TemplateChildNode, options::WhitespaceStrategy};
use vize_parser::{ParserOptions, parse_with_options};
use vize_shared_lib::Allocator;

#[test]
fn preformatted_text_follows_the_elements_namespace() {
    for (source, namespace, condense, preserve) in [
        ("<pre>\n\nline</pre>", Namespace::Html, "\nline", "\nline"),
        (
            "<svg><pre>\n\nline</pre></svg>",
            Namespace::Svg,
            " line",
            "\n\nline",
        ),
        (
            "<svg><foreignObject><pre>\n\nline</pre></foreignObject></svg>",
            Namespace::Html,
            "\nline",
            "\nline",
        ),
    ] {
        for (whitespace, expected) in [
            (WhitespaceStrategy::Condense, condense),
            (WhitespaceStrategy::Preserve, preserve),
        ] {
            let allocator = Allocator::new();
            let (root, errors) = parse_with_options(
                &allocator,
                source,
                ParserOptions {
                    whitespace,
                    is_pre_tag: |tag| tag == "pre",
                    ..Default::default()
                },
            );
            assert_eq!(errors.len(), 0);
            let mut children = root.children.as_slice();
            loop {
                let [TemplateChildNode::Element(element)] = children else {
                    panic!("one element per level")
                };
                if element.tag == "pre" {
                    assert_eq!(element.ns, namespace);
                    let [TemplateChildNode::Text(text)] = element.children.as_slice() else {
                        panic!("one text child")
                    };
                    assert_eq!(text.content, expected);
                    break;
                }
                children = element.children.as_slice();
            }
        }
    }
}
