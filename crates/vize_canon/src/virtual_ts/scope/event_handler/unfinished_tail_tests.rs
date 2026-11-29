//! Rejected handler tails never make the generated module unparseable.

use std::path::Path;

use oxc_allocator::Allocator;
use oxc_parser::Parser;
use oxc_span::SourceType;

use crate::batch::generate_vue_content_mapper_transform;

#[test]
fn rejected_handler_tails_keep_one_complete_authored_diagnostic_and_parseable_projection() {
    for (tag, event, value) in [
        ("button", "click", "() => count +"),
        ("Child", "save", "() => count +"),
        ("button", "click", "count +"),
        ("button", "click", "() => count + /* tail */"),
        ("Child", "save", "(value: number) => value +"),
        ("button", "click", "() => count."),
    ] {
        check_projection(
            &vize_carton::cstr!("<{tag} @{event}=\"{value}\" />"),
            value,
            "Error parsing JavaScript expression: Unexpected token",
        );
    }
}

#[test]
fn rejected_chain_conditions_keep_one_complete_authored_diagnostic_and_parseable_projection() {
    for (value, message) in [
        (
            "load(",
            "Error parsing JavaScript expression: Expected `)` but found `EOF`",
        ),
        (
            "count + ++",
            "Error parsing JavaScript expression: Unexpected token",
        ),
    ] {
        check_projection(
            &vize_carton::cstr!("<p v-if=\"ready\" /><p v-else-if=\"{value}\" />"),
            value,
            message,
        );
    }
}

#[test]
fn valid_statement_handler_tails_keep_all_statements_without_diagnostics() {
    for (tag, event) in [("button", "click"), ("Child", "save")] {
        for value in ["first(); count++", "first(); count--"] {
            let source = vize_carton::cstr!(
                "<script setup lang=\"ts\">import Child from './Child.vue'; const first = () => {{}}; let count = 1;</script><template><{tag} @{event}=\"{value}\" /></template>"
            );
            let transformed = generate_vue_content_mapper_transform(Path::new("App.vue"), &source)
                .expect("statement handler transform");
            assert_eq!(transformed.diagnostics, [], "{value}: {transformed:#?}");
            let authored_start = source.find(value).expect("complete authored handler");
            // This inline statement body has one event-scope owner. Its
            // complete verbatim mapping must retain both statements and the
            // postfix operator; a repaired prefix cannot satisfy this oracle.
            let handlers: Vec<_> = transformed
                .mappings
                .iter()
                .filter_map(|span| {
                    let [generated, length, original, original_length, kind, _] = span.0;
                    (original == authored_start && original_length == value.len() && kind == 0)
                        .then(|| {
                            (
                                transformed.text.get(generated..generated + length),
                                original,
                                original_length,
                                kind,
                            )
                        })
                })
                .collect();
            assert_eq!(
                handlers,
                [(Some(value), authored_start, value.len(), 0)],
                "{value}: one complete mapped statement handler; {transformed:#?}"
            );
            let allocator = Allocator::default();
            let parsed = Parser::new(&allocator, &transformed.text, SourceType::ts()).parse();
            assert!(
                !parsed.panicked && parsed.diagnostics.is_empty(),
                "{value}: {:?}\n{}",
                parsed.diagnostics,
                transformed.text
            );
        }
    }
}

#[test]
fn rejected_handler_prefix_mappings_skip_leading_unicode_whitespace() {
    for value in [" missing +", "\u{2003}\tmissing +", "  missing. +"] {
        let source = vize_carton::cstr!(
            "<script setup lang=\"ts\">const café = 'é'; void café;</script><template><button @click=\"{value}\" /></template>"
        );
        let transformed = generate_vue_content_mapper_transform(Path::new("App.vue"), &source)
            .expect("spaced handler transform");
        let expected_start = source.find("missing").expect("authored missing identifier");
        let retained: Vec<_> = transformed
            .mappings
            .iter()
            .filter_map(|span| {
                let [generated, length, original, original_length, _, _] = span.0;
                (transformed.text.get(generated..generated + length) == Some("missing"))
                    .then_some((original, original_length))
            })
            .collect();
        assert!(!retained.is_empty(), "{value}: {transformed:#?}");
        for actual in retained {
            assert_eq!(actual, (expected_start, "missing".len()), "{value}");
        }
    }
}

fn check_projection(template: &str, value: &str, expected_message: &str) {
    let source = vize_carton::cstr!(
        "<script setup lang=\"ts\">\nimport Child from './Child.vue';\nconst café = 'é'; let count = 1; const ready = true; const load = () => true; void café;\n</script>\n<template>\n{template}\n</template>\n"
    );
    let transformed =
        generate_vue_content_mapper_transform(Path::new("App.vue"), &source).expect("transform");
    let diagnostics: Vec<_> = transformed
        .diagnostics
        .iter()
        .map(|diagnostic| {
            (
                diagnostic.code,
                diagnostic.start,
                diagnostic.length,
                diagnostic.message_text.as_str(),
            )
        })
        .collect();
    let byte_start = source.find(value).expect("authored value");
    assert_eq!(
        diagnostics,
        [(100002, byte_start, 1, expected_message)],
        "{template} {value}: {transformed:#?}"
    );
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, &transformed.text, SourceType::ts()).parse();
    assert!(
        !parsed.panicked && parsed.diagnostics.is_empty(),
        "{template} {value}: {:?}\n{}",
        parsed.diagnostics,
        transformed.text
    );
}
