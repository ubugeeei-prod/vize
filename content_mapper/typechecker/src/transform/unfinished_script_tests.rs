//! A script that does not parse is the last text of its command-line module.

use std::path::Path;

use super::{
    CONTENT_MAPPER_VIRTUAL_EXTENSION, ContentMapperTransform, ContentMapperTransformOptions,
    generate_vue_content_mapper_transform_with_options,
};

macro_rules! fixture {
    ($name:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/script-syntax-isolation/",
            $name,
            ".vue.txt"
        ))
    };
}

const STUB: &str = crate::virtual_ts::ERROR_COMPONENT_STUB;

fn transform(source: &str, diagnostics_only: bool) -> ContentMapperTransform {
    generate_vue_content_mapper_transform_with_options(
        Path::new("App.vue"),
        source,
        ContentMapperTransformOptions::default().with_diagnostics_only(diagnostics_only),
    )
    .unwrap()
}

/// The authored text between an opening and the next closing script tag.
fn script<'a>(source: &'a str, tag: &str) -> (usize, &'a str) {
    let start = source.find(tag).unwrap() + tag.len();
    let end = start + source[start..].find("</script>").unwrap();
    (start, &source[start..end])
}

/// `(generated, authored)` text of each span, with its authored start.
fn spans<'a>(
    source: &'a str,
    transform: &'a ContentMapperTransform,
) -> Vec<(&'a str, &'a str, usize)> {
    transform
        .mappings
        .iter()
        .map(|span| {
            let [generated, generated_len, original, original_len, ..] = span.0;
            (
                &transform.text[generated..generated + generated_len],
                &source[original..original + original_len],
                original,
            )
        })
        .collect()
}

#[test]
fn an_unfinished_script_ends_its_module_and_is_mapped_whole() {
    let setup_ts = "<script setup lang=\"ts\">";
    let setup_tsx = "<script setup lang=\"tsx\">";
    for (source, tag, extension, prefix) in [
        (fixture!("Block"), setup_ts, ".ts", STUB),
        (fixture!("Class"), setup_ts, ".ts", STUB),
        (fixture!("TypeLiteral"), setup_ts, ".ts", STUB),
        (fixture!("Call"), setup_ts, ".ts", STUB),
        (fixture!("Text"), setup_ts, ".ts", STUB),
        (fixture!("Initializer"), setup_ts, ".ts", STUB),
        (fixture!("Member"), setup_ts, ".ts", STUB),
        (fixture!("ExtraBrace"), setup_ts, ".ts", STUB),
        (fixture!("GenericArrow"), setup_ts, ".ts", STUB),
        (fixture!("PugTemplate"), setup_ts, ".ts", STUB),
        (fixture!("Element"), setup_tsx, ".tsx", STUB),
        (fixture!("Fragment"), setup_tsx, ".tsx", STUB),
        (
            fixture!("OptionsDefault"),
            "<script lang=\"ts\">",
            ".ts",
            "",
        ),
    ] {
        for source in [source.into(), source.replace('\n', "\r\n")] {
            let transform = transform(&source, true);
            let (start, body) = script(&source, tag);
            assert_eq!(transform.extension, extension);
            assert_eq!(transform.text, vize_shared_lib::cstr!("{prefix}{body}"));
            assert_eq!(spans(&source, &transform), [(body, body, start)]);
        }
    }
}

#[test]
fn unchecked_javascript_stays_unchecked() {
    for (source, tag) in [
        (fixture!("PlainElement"), "<script setup lang=\"jsx\">"),
        (fixture!("PlainScript"), "<script setup>"),
    ] {
        let transform = transform(source, true);
        let (start, body) = script(source, tag);
        assert_eq!(transform.extension, CONTENT_MAPPER_VIRTUAL_EXTENSION);
        assert_eq!(
            transform.text,
            vize_shared_lib::cstr!("// @ts-nocheck\n{STUB}{body}")
        );
        assert_eq!(spans(source, &transform), [(body, body, start)]);
    }
}

#[test]
fn the_block_that_does_not_parse_follows_the_other_block() {
    let source = fixture!("Blocks");
    let transform = transform(source, true);
    let (classic_start, classic) = script(source, "<script lang=\"ts\">");
    let (setup_start, setup) = script(source, "<script setup lang=\"ts\">");
    assert_eq!(
        transform.text,
        vize_shared_lib::cstr!("{STUB}{setup}\n;\n{classic}")
    );
    assert_eq!(
        spans(source, &transform),
        [
            (setup, setup, setup_start),
            (";", "\n", setup_start + setup.len() - 1),
            (classic, classic, classic_start)
        ]
    );
}

#[test]
fn two_blocks_that_do_not_parse_keep_their_order() {
    let source = fixture!("BothBlocks");
    let transform = transform(source, true);
    let (_, classic) = script(source, "<script lang=\"ts\">");
    let (_, setup) = script(source, "<script setup lang=\"ts\">");
    assert_eq!(
        transform.text,
        vize_shared_lib::cstr!("{STUB}{classic}\n;\n{setup}")
    );
}

#[test]
fn editor_hosts_and_valid_scripts_keep_the_full_projection() {
    let source = fixture!("Block");
    for transform in [
        transform(source, false),
        transform(&source.replace("function open() {\n", ""), true),
    ] {
        assert_eq!(transform.extension, CONTENT_MAPPER_VIRTUAL_EXTENSION);
        assert_eq!(transform.text.matches("function __setup").count(), 1);
    }
}

#[test]
fn a_recovered_syntax_error_keeps_the_full_projection() {
    // The parser recovers from the empty attribute value.
    let source = "<script setup lang=\"tsx\">\nconst view = <a href={} />;\n</script>\n<template><component :is=\"view\" /></template>\n";
    let transform = transform(source, true);
    assert_eq!(transform.text.matches("function __setup").count(), 1);
}
