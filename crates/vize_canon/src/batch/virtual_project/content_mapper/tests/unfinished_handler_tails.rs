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
        let source = vize_carton::cstr!(
            "<script setup lang=\"ts\">\nimport Child from './Child.vue';\nconst café = 'é'; let count = 1; void café;\n</script>\n<template>\n<{tag} @{event}=\"{value}\" />\n</template>\n"
        );
        let transformed = generate_vue_content_mapper_transform(Path::new("App.vue"), &source)
            .expect("transform");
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
            [(
                100002,
                byte_start,
                1,
                "Error parsing JavaScript expression: Unexpected token"
            )],
            "{tag} {value}: {transformed:#?}"
        );
        let allocator = Allocator::default();
        let parsed = Parser::new(&allocator, &transformed.text, SourceType::ts()).parse();
        assert!(
            !parsed.panicked && parsed.diagnostics.is_empty(),
            "{tag} {value}: {:?}\n{}",
            parsed.diagnostics,
            transformed.text
        );
    }
}
