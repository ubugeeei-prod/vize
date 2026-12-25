#![cfg(test)]

use serde_json::{Value, json};
use vize_parser::{
    ElementNode, ParserOptions, PropNode, TemplateChildNode, WhitespaceStrategy,
    parse_document_with_options,
};
use vize_shared_lib::{Allocator, ErrorCode, Namespace, is_platform_tag};

const CORPUS: &str = include_str!("fixtures/document/html-phrasing.json");

fn namespace(value: Namespace) -> &'static str {
    match value {
        Namespace::Html => "html",
        Namespace::Svg => "svg",
        Namespace::MathMl => "mathml",
    }
}

fn packet(children: &[TemplateChildNode<'_>]) -> (Vec<Value>, Vec<Value>) {
    fn direct_nodes(element: &ElementNode<'_>) -> Vec<Value> {
        element
            .children
            .iter()
            .map(|child| match child {
                TemplateChildNode::Element(child) => {
                    json!([1, child.tag.to_ascii_lowercase()])
                }
                TemplateChildNode::Text(child) => json!([3, child.content]),
                TemplateChildNode::Comment(child) => json!([8, child.content]),
                unexpected => panic!("unexpected phrasing child: {unexpected:?}"),
            })
            .collect()
    }

    fn walk(
        children: &[TemplateChildNode<'_>],
        parent: Option<usize>,
        elements: &mut Vec<Value>,
        nodes: &mut Vec<Value>,
    ) {
        for child in children {
            let TemplateChildNode::Element(element) = child else {
                continue;
            };
            let index = elements.len();
            let attributes: Vec<_> = element
                .props
                .iter()
                .map(|prop| match prop {
                    PropNode::Attribute(attribute) => json!([
                        attribute.name.to_ascii_lowercase(),
                        attribute.value.as_ref().map_or("", |value| value.content)
                    ]),
                    PropNode::Directive(directive) => {
                        panic!("unexpected phrasing directive: {directive:?}")
                    }
                })
                .collect();
            elements.push(json!([
                element.tag.to_ascii_lowercase(),
                namespace(element.ns),
                parent,
                attributes
            ]));
            if !element.tag.eq_ignore_ascii_case("html")
                && !element.tag.eq_ignore_ascii_case("head")
            {
                nodes.push(json!([
                    element.tag.to_ascii_lowercase(),
                    direct_nodes(element)
                ]));
            }
            walk(&element.children, Some(index), elements, nodes);
        }
    }

    let mut elements = Vec::new();
    let mut nodes = Vec::new();
    walk(children, None, &mut elements, &mut nodes);
    (elements, nodes)
}

fn lowercase_nodes(rows: &Value) -> Value {
    Value::Array(
        rows.as_array()
            .unwrap()
            .iter()
            .map(|row| {
                let children = row[1]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|child| {
                        if child[0] == 1 {
                            json!([1, child[1].as_str().unwrap().to_ascii_lowercase()])
                        } else {
                            child.clone()
                        }
                    })
                    .collect::<Vec<_>>();
                json!([row[0].as_str().unwrap().to_ascii_lowercase(), children])
            })
            .collect(),
    )
}

#[test]
fn phrasing_packets_match_the_shipped_document_parser() {
    let cases: Vec<Value> = serde_json::from_str(CORPUS).unwrap();
    assert_eq!(cases.len(), 8);
    for case in cases {
        let label = case["name"].as_str().unwrap();
        let source = case["source"].as_str().unwrap();
        let allocator = Allocator::default();
        let options = ParserOptions {
            is_native_tag: Some(is_platform_tag),
            whitespace: WhitespaceStrategy::Preserve,
            ..ParserOptions::default()
        };
        let (root, errors) = parse_document_with_options(&allocator, source, options);
        let expected_errors = case["legacyErrors"]
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or_default();
        assert_eq!(errors.len(), expected_errors.len(), "{label}: {errors:?}");
        for (error, expected) in errors.iter().zip(expected_errors) {
            let code = match expected.as_str().unwrap() {
                "DuplicateAttribute" => ErrorCode::DuplicateAttribute,
                other => panic!("unregistered legacy error: {other}"),
            };
            assert_eq!(error.code, code, "{label}: {errors:?}");
        }

        let (elements, nodes) = packet(&root.children);
        let expected_elements: Vec<_> = case
            .get("legacyElements")
            .unwrap_or(&case["elements"])
            .as_array()
            .unwrap()
            .iter()
            .map(|row| {
                json!([
                    row[0].as_str().unwrap().to_ascii_lowercase(),
                    row[1],
                    row[2],
                    row[3]
                ])
            })
            .collect();
        assert_eq!(elements, expected_elements, "elements: {label}");
        assert_eq!(
            json!(nodes),
            lowercase_nodes(&case["nodes"]),
            "nodes: {label}"
        );
    }
}
