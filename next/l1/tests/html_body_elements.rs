#![cfg(test)]

use serde_json::{Value, json};
use vize_ir_l1::markup::htmlish::document::{
    DocumentHtmlNode, DocumentHtmlRefusal as Refusal, ParsedDocument,
};
use vize_shared_lib::{Allocator, Namespace, SourceRoot, String};

const CORPUS: &str = include_str!("fixtures/document/html-body-elements.json");

fn namespace(value: Namespace) -> &'static str {
    match value {
        Namespace::Html => "html",
        Namespace::Svg => "svg",
        Namespace::MathMl => "mathml",
    }
}

#[test]
fn body_element_packets_retain_the_complete_browser_and_legacy_tree() {
    let cases: Vec<Value> = serde_json::from_str(CORPUS).unwrap();
    assert_eq!(cases.len(), 9);
    for case in cases {
        let label = case["name"].as_str().unwrap();
        let source = case["source"].as_str().unwrap();
        let arena = Allocator::default();
        let owner = ParsedDocument::lex_in(&arena, SourceRoot::new(source).unwrap());
        let tree = owner.html_structure().expect(label);
        let elements: Vec<_> = tree.elements().collect();
        let actual_elements: Vec<_> = elements
            .iter()
            .map(|element| {
                assert!(core::ptr::eq(element.owner(), &owner));
                let parent = element.parent().map(|parent| {
                    elements
                        .iter()
                        .position(|candidate| candidate.opening_span() == parent.opening_span())
                        .unwrap()
                });
                let attributes: Vec<_> = element
                    .attributes()
                    .map(|attribute| {
                        let name: String = attribute.name_characters().collect();
                        let value: String = attribute.value_characters().collect();
                        json!([name, value])
                    })
                    .collect();
                json!([
                    element.name(),
                    namespace(element.namespace()),
                    parent,
                    attributes
                ])
            })
            .collect();
        assert_eq!(
            json!(actual_elements),
            case["elements"],
            "elements: {label}"
        );

        let actual_nodes: Vec<_> = elements
            .iter()
            .filter(|element| !matches!(element.name(), "html" | "head"))
            .map(|element| {
                let children: Vec<_> = element
                    .child_nodes()
                    .expect(label)
                    .map(|child| match child.expect(label) {
                        DocumentHtmlNode::Element(child) => json!([1, child.name()]),
                        DocumentHtmlNode::Text(text) => {
                            assert!(core::ptr::eq(text.owner(), &owner));
                            let value: String = text.characters().collect();
                            json!([3, value])
                        }
                        DocumentHtmlNode::Comment(comment) => {
                            assert!(core::ptr::eq(comment.owner(), &owner));
                            let value: String = comment.characters().collect();
                            json!([8, value])
                        }
                    })
                    .collect();
                json!([element.name(), children])
            })
            .collect();
        assert_eq!(json!(actual_nodes), case["nodes"], "nodes: {label}");
    }
}

fn envelope(body: &str) -> String {
    vize_shared_lib::cstr!("<!DOCTYPE html><html><head></head><body>{body}</body></html>")
}

#[test]
fn body_element_recovery_edges_keep_typed_refusals() {
    for body in [
        "<form><form>x</form></form>",
        "<button><button>x</button></button>",
        "<h1><h2>x</h2></h1>",
    ] {
        let source = envelope(body);
        let arena = Allocator::default();
        let owner = ParsedDocument::lex_in(&arena, SourceRoot::new(&source).unwrap());
        assert!(
            matches!(owner.html_structure(), Err(Refusal::ImpliedEnd(_))),
            "{body}"
        );
    }

    for body in ["<param></param>", "<audio>", "<prefixvideo></prefixvideo>"] {
        let source = envelope(body);
        let arena = Allocator::default();
        let owner = ParsedDocument::lex_in(&arena, SourceRoot::new(&source).unwrap());
        assert!(owner.html_structure().is_err(), "{body}");
    }
}
