#![cfg(test)]

use serde_json::{Value, json};
use vize_parser::{
    ElementNode, ParserOptions, TemplateChildNode, WhitespaceStrategy, parse_document_with_options,
};
use vize_shared_lib::{Allocator, ErrorCode, Namespace, is_platform_tag};

const CORPUS: &str = include_str!("fixtures/document/html-foreign-content.json");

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
                unexpected => panic!("unexpected foreign child: {unexpected:?}"),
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
            elements.push(json!([
                element.tag.to_ascii_lowercase(),
                namespace(element.ns),
                parent,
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
fn admitted_foreign_packets_match_the_shipped_document_parser() {
    let cases: Vec<Value> = serde_json::from_str(CORPUS).unwrap();
    let admitted: Vec<_> = cases.iter().filter(|case| case["legacy"] == true).collect();
    assert_eq!(admitted.len(), 9);
    for case in admitted {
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
                "ExtendPoint" => ErrorCode::ExtendPoint,
                other => panic!("unregistered legacy error: {other}"),
            };
            assert_eq!(error.code, code, "{label}: {errors:?}");
        }

        let (elements, nodes) = packet(&root.children);
        let expected_elements: Vec<_> = case["elements"]
            .as_array()
            .unwrap()
            .iter()
            .map(|row| {
                json!([
                    row[0].as_str().unwrap().to_ascii_lowercase(),
                    row[1],
                    row[2],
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
