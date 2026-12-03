//! Source-only observer for the existing CLI's complete upstream job boundary.
use super::{Job, pending_blocks};
use vize_l0::Allocator;
use vize_l0::config::{VueDialect, VueVersion};
use vize_l1::container::vue::{DescriptorIssueCode, DescriptorOptions, Vue};
use vize_l1::markup::SurfaceParseOptions;
use vize_l1_to_l2::style::preprocess_inputs::{OriginalPreprocessorInput, PreprocessorInputIssue};

fn options() -> DescriptorOptions {
    DescriptorOptions {
        version: VueVersion::V3,
        dialect: VueDialect::Vue,
        template: SurfaceParseOptions::default(),
    }
}

fn compare_complete_jobs(source: &str) {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("雪😀.vue");
    std::fs::write(&path, source).unwrap();
    let pending = pending_blocks(&path);
    let source = vize_carton::source_io::read_to_string(&path).unwrap();
    let absolute = std::path::absolute(&path).unwrap();
    let arena = Allocator::default();
    let owner = Vue.observe_descriptor(&arena, &source, options());
    let inputs = owner
        .admitted()
        .unwrap()
        .styles()
        .filter_map(|style| OriginalPreprocessorInput::from_style(style).unwrap())
        .collect::<Vec<_>>();
    let baseline = pending
        .iter()
        .map(|block| Job {
            file: &block.absolute,
            lang: &block.lang,
            source: &block.source,
        })
        .collect::<Vec<_>>();
    let native = inputs
        .iter()
        .map(|input| Job {
            file: &absolute,
            lang: input.upstream_language(),
            source: input.source(),
        })
        .collect::<Vec<_>>();
    assert_eq!(
        serde_json::to_value(native).unwrap(),
        serde_json::to_value(baseline).unwrap()
    );
    assert_eq!(
        inputs
            .iter()
            .map(|input| (
                path.clone(),
                absolute.clone(),
                input.style_index(),
                input.upstream_language().to_owned(),
                input.source().to_owned(),
                input.first_line(),
            ))
            .collect::<Vec<_>>(),
        pending
            .iter()
            .map(|block| (
                block.file.clone(),
                block.absolute.clone(),
                block.index,
                block.lang.as_str().to_owned(),
                block.source.as_str().to_owned(),
                block.first_line,
            ))
            .collect::<Vec<_>>()
    );
}

#[test]
fn original_requests_match_all_sixteen_current_cli_evaluation_inputs() {
    let mut rows = 0;
    for (lang, bodies) in [
        (
            "scss",
            [
                "$gap: 2px; .card { width: $gap; }",
                "@mixin size { width: 2px; } .card { @include size; }",
                "$name: card; .#{$name} { width: 2px; }",
                ".card { .child { width: 2px; } }",
            ],
        ),
        (
            "sass",
            [
                "$gap: 2px\n.card\n  width: $gap\n",
                "=size\n  width: 2px\n.card\n  +size\n",
                "$name: card\n.#{$name}\n  width: 2px\n",
                ".card\n  .child\n    width: 2px\n",
            ],
        ),
        (
            "less",
            [
                "@gap: 2px; .card { width: @gap; }",
                ".size() { width: 2px; } .card { .size(); }",
                "@name: card; .@{name} { width: 2px; }",
                ".card { .child { width: 2px; } }",
            ],
        ),
        (
            "stylus",
            [
                "gap = 2px\n.card\n  width gap\n",
                "size(n)\n  width n\n.card\n  size(2px)\n",
                "name = 'card'\n.{name}\n  width 2px\n",
                ".card\n  .child\n    width 2px\n",
            ],
        ),
    ] {
        for body in bodies {
            compare_complete_jobs(&format!(
                "<!-- 雪😀 -->\r\n<template><div /></template>\r\n<style lang='{lang}'>{body}</style>"
            ));
            rows += 1;
        }
    }
    assert_eq!(rows, 16);
}

#[test]
fn original_request_vectors_keep_aliases_plain_css_style_order_and_raw_errors() {
    compare_complete_jobs(
        "<!-- 雪😀 -->\r\n<template><div /></template>\r\n<style>.plain {}</style><script>export default {}</script>\r\n<style module='雪' lang='SCSS' scoped>$gap: 2px; .a {width:$gap}</style>\r\n<style lang='Sass'>=size\n  width: 2px\n.a\n  +size\n</style>\r\n<style lang='LESS'>@name: a; .@{name} {width:2px}</style>\r\n<style lang='styl'>gap = 2px\n.a\n  width gap\n</style>\r\n<style lang='STYL'>.braced { width: PI; }</style>",
    );
    compare_complete_jobs(
        "<template><div /></template><style>.plain {}</style><style lang='postcss'>.second {}</style>",
    );
    compare_complete_jobs(
        "<template><div /></template><style lang='scss'>@mixin broken { width: (;</style>",
    );
}

#[test]
fn observer_records_opaque_and_external_policy_without_activating_a_replacement() {
    let directory = tempfile::tempdir().unwrap();
    for (name, source, issue, expected_jobs) in [
        (
            "external",
            "<template><div /></template><style lang='scss' src='./external.scss'></style><style lang='less'>@gap: 2px; .a {width:@gap}</style>",
            DescriptorIssueCode::ExternalSource,
            1,
        ),
        (
            "duplicate",
            "<template><div /></template><style lang='sass' lang='scss'>$gap: 2px; .a {width:$gap}</style>",
            DescriptorIssueCode::DuplicateAttribute,
            1,
        ),
    ] {
        let path = directory.path().join(format!("{name}.vue"));
        std::fs::write(&path, source).unwrap();
        assert_eq!(pending_blocks(&path).len(), expected_jobs);
        let arena = Allocator::default();
        let owner = Vue.observe_descriptor(&arena, source, options());
        assert!(
            owner
                .admitted()
                .unwrap_err()
                .issues()
                .iter()
                .any(|found| found.code == issue)
        );
    }
    let opaque = "<template><div /></template><style lang='opaque'>raw @input</style><style lang='scss'>$gap: 2px; .a {width:$gap}</style>";
    let path = directory.path().join("opaque.vue");
    std::fs::write(&path, opaque).unwrap();
    assert_eq!(pending_blocks(&path).len(), 1);
    let arena = Allocator::default();
    let owner = Vue.observe_descriptor(&arena, opaque, options());
    let mut styles = owner.admitted().unwrap().styles();
    assert!(matches!(
        OriginalPreprocessorInput::from_style(styles.next().unwrap()),
        Err(PreprocessorInputIssue::Language)
    ));
    assert!(
        OriginalPreprocessorInput::from_style(styles.next().unwrap())
            .unwrap()
            .is_some()
    );
}
