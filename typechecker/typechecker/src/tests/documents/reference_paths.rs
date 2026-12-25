#![expect(clippy::unwrap_used, reason = "exact authored projection laws")]

use std::path::Path;

use crate::batch::{ImportRewriter, generate_vue_document_virtual_ts};
use crate::virtual_ts::VirtualTsOptions;
use vize_carton::String;

#[test]
fn document_projection_rejects_unrepresentable_paths_with_a_configuration_error() {
    for (path, reason) in [
        (
            "types\nb.d.ts",
            "line breaks and NUL are not representable in a TypeScript reference path",
        ),
        (
            "types\rb.d.ts",
            "line breaks and NUL are not representable in a TypeScript reference path",
        ),
        (
            "types\0b.d.ts",
            "line breaks and NUL are not representable in a TypeScript reference path",
        ),
        (
            "types\u{2028}b.d.ts",
            "line breaks and NUL are not representable in a TypeScript reference path",
        ),
        (
            "types\u{2029}b.d.ts",
            "line breaks and NUL are not representable in a TypeScript reference path",
        ),
        (
            "types'\"b.d.ts",
            "a TypeScript reference path cannot contain both quote delimiters",
        ),
    ] {
        let options = VirtualTsOptions {
            reference_paths: vec![String::from(path)],
            ..Default::default()
        };
        let result = generate_vue_document_virtual_ts(
            Path::new("App.vue"),
            "<script setup lang=\"ts\">const value = 1;</script><template>{{ value }}</template>",
            &options,
            &ImportRewriter::new(),
            false,
        );
        let error = result.err().unwrap();
        assert_eq!(
            error.to_string(),
            vize_carton::cstr!(
                "Configuration error: Invalid declaration reference path {path:?}: {reason}"
            )
        );
    }
}

#[test]
fn literal_reference_headers_preserve_complete_authored_token_ranges() {
    let source = "<script setup lang=\"ts\">\nconst authoredMarker: number = 1;\n</script>\n<template>{{ authoredMarker }}</template>\n";
    let options = VirtualTsOptions {
        reference_paths: vec![String::from("/tmp/a\"b&雪/types.d.ts")],
        ..Default::default()
    };
    let output = generate_vue_document_virtual_ts(
        Path::new("App.vue"),
        source,
        &options,
        &ImportRewriter::new(),
        false,
    )
    .unwrap();
    let authored = source.find("authoredMarker").unwrap();
    let generated = output.code.find("const authoredMarker").unwrap() + "const ".len();
    assert_eq!(output.mapping.to_generated(authored), Some(generated));
    assert_eq!(output.mapping.to_authored(generated), Some(authored));
    assert_eq!(
        output
            .mapping
            .diagnostic_range_to_authored(generated, generated + "authoredMarker".len()),
        Some((authored, authored + "authoredMarker".len()))
    );
}
