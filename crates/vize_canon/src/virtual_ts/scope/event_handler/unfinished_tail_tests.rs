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
