extern crate std;

use super::{OriginalPreprocessorInput, PreprocessorInputIssue, PreprocessorResultIssue};
use alloc::{format, string::String, vec::Vec};
use serde_json::{Value, json};
use vize_l0::Allocator;
use vize_l0::config::{VueDialect, VueVersion};
use vize_l1::container::vue::{DescriptorIssueCode, DescriptorOptions, Vue};
use vize_l1::markup::SurfaceParseOptions;

fn options() -> DescriptorOptions {
    DescriptorOptions {
        version: VueVersion::V3,
        dialect: VueDialect::Vue,
        template: SurfaceParseOptions::default(),
    }
}

fn record(id: &str, value: Value) {
    let Some(root) = std::env::var_os("VIZE_UPSTREAM_INPUT_RECORDS") else {
        return;
    };
    assert!(
        id.bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
    );
    let root = std::path::PathBuf::from(root);
    std::fs::create_dir_all(&root).unwrap();
    let source = value.get("source").unwrap().as_str().unwrap();
    std::fs::write(root.join(format!("{id}.source.vue")), source).unwrap();
    std::fs::write(
        root.join(format!("{id}.json")),
        serde_json::to_vec(&value).unwrap(),
    )
    .unwrap();
}

fn fact(input: &OriginalPreprocessorInput<'_, '_>, source: &str) -> Value {
    let block = input.block();
    let span = block.span();
    let slice = source.get(span.start as usize..span.end as usize).unwrap();
    json!({
        "body":input.source(), "block":[span.start,span.end],
        "language":format!("{:?}",input.language()), "upstreamLanguage":input.upstream_language(),
        "containerIndex":input.container_index(), "styleIndex":input.style_index(), "firstLine":input.first_line(),
        "attrs":input.attrs().iter().map(|attr| json!({"name":attr.name,"value":attr.value,"span":[attr.span.start,attr.span.end]})).collect::<Vec<_>>(),
        "rootIdentity":core::ptr::eq(block.root_source(),source),
        "sliceIdentity":core::ptr::eq(input.source(),slice),
        "versionMatches":input.source_version().check(input).is_ok(),
    })
}

#[test]
fn all_four_upstream_inputs_keep_variables_mixins_interpolation_and_nesting_verbatim() {
    let mut count = 0;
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
        for (index, body) in bodies.into_iter().enumerate() {
            let source = format!(
                "<!-- 雪😀 -->\r\n<template><div /></template>\r\n<style lang='{lang}'>{body}</style>"
            );
            let arena = Allocator::default();
            let owner = Vue.observe_descriptor(&arena, &source, options());
            let style = owner.admitted().unwrap().styles().next().unwrap();
            let input = OriginalPreprocessorInput::from_style(style)
                .unwrap()
                .unwrap();
            assert_eq!(input.upstream_language(), lang);
            assert_eq!(input.source(), body);
            assert!(core::ptr::eq(input.source(), style.block().source()));
            assert!(core::ptr::eq(input.block().root_source(), source.as_str()));
            assert_eq!(input.first_line(), 3);
            let id = format!("unit-{lang}-{index}");
            record(
                &id,
                json!({"schema":"vize-upstream-unit-v1","kind":"canonical","id":id,"source":source,"facts":[fact(&input,&source)]}),
            );
            count += 1;
        }
    }
    assert_eq!(count, 16);
}

#[test]
fn original_attributes_aliases_order_and_malformed_styles_are_request_facts() {
    let source = "<!-- 雪😀 -->\r\n<template><div /></template>\r\n<style>.css {}</style>\r\n<script>export default {}</script>\r\n<style module='雪😀' lang='STYL' scoped>.brace { width: PI; }</style>\r\n<style lang='Sass'>=broken\n  color: (\n</style>";
    let arena = Allocator::default();
    let owner = Vue.observe_descriptor(&arena, source, options());
    let mut styles = owner.admitted().unwrap().styles();
    assert!(
        OriginalPreprocessorInput::from_style(styles.next().unwrap())
            .unwrap()
            .is_none()
    );
    let stylus = OriginalPreprocessorInput::from_style(styles.next().unwrap())
        .unwrap()
        .unwrap();
    assert_eq!(stylus.upstream_language(), "stylus");
    assert_eq!(stylus.style_index(), 1);
    assert_eq!(stylus.container_index(), 3);
    assert_eq!(stylus.first_line(), 5);
    assert_eq!(
        stylus
            .attrs()
            .iter()
            .map(|attr| (attr.name, attr.value))
            .collect::<Vec<_>>(),
        [
            ("module", Some("雪😀")),
            ("lang", Some("STYL")),
            ("scoped", None)
        ]
    );
    for attr in stylus.attrs() {
        assert!(stylus.block().contains_root_span(attr.span));
    }
    // The original Stylus reader remains conservative; this cannot gate a job.
    assert!(!stylus.authored_classes().unwrap().is_complete());
    let malformed = OriginalPreprocessorInput::from_style(styles.next().unwrap())
        .unwrap()
        .unwrap();
    assert_eq!(malformed.upstream_language(), "sass");
    assert_eq!(malformed.source(), "=broken\n  color: (\n");
    assert_eq!(malformed.style_index(), 2);
    assert!(styles.next().is_none());
    record(
        "unit-alias-layout",
        json!({
            "schema":"vize-upstream-unit-v1","kind":"alias-layout","id":"unit-alias-layout","source":source,
            "facts":[fact(&stylus,source),fact(&malformed,source)],"cssSkipped":true,
            "observedStylusComplete":stylus.authored_classes().unwrap().is_complete(),
        }),
    );
}

#[test]
fn upstream_responses_reject_siblings_foreign_identical_and_stale_source_versions() {
    let body = ".card { width: $gap; }";
    let source = format!(
        "<template><div /></template><style lang='scss'>{body}</style><style lang='scss'>{body}</style>"
    );
    let foreign = source.clone();
    let stale = source.replace("$gap", "$pad");
    let arena = Allocator::default();
    let owner = Vue.observe_descriptor(&arena, &source, options());
    let mut styles = owner.admitted().unwrap().styles();
    let first = OriginalPreprocessorInput::from_style(styles.next().unwrap())
        .unwrap()
        .unwrap();
    let sibling = OriginalPreprocessorInput::from_style(styles.next().unwrap())
        .unwrap()
        .unwrap();
    let result = first.associate_result(String::from(".card { width: 2px; }"));
    assert_eq!(result.for_input(&first).unwrap(), ".card { width: 2px; }");
    assert_eq!(
        result.for_input(&sibling),
        Err(PreprocessorResultIssue::StyleSelection)
    );
    let mut foreign_results = Vec::new();
    for source in [&foreign, &stale] {
        let other_arena = Allocator::default();
        let other_owner = Vue.observe_descriptor(&other_arena, source, options());
        let other = OriginalPreprocessorInput::from_style(
            other_owner.admitted().unwrap().styles().next().unwrap(),
        )
        .unwrap()
        .unwrap();
        assert_eq!(
            result.for_input(&other),
            Err(PreprocessorResultIssue::SourceVersion)
        );
        assert_eq!(
            first.source_version().check(&other),
            Err(PreprocessorResultIssue::SourceVersion)
        );
        foreign_results.push(json!({
            "source":source,
            "result":result.for_input(&other).map_err(|issue|format!("{issue:?}")),
            "version":first.source_version().check(&other).map_err(|issue|format!("{issue:?}")),
        }));
    }
    record(
        "unit-versions",
        json!({
            "schema":"vize-upstream-unit-v1","kind":"versions","id":"unit-versions","source":source,
            "facts":[fact(&first,&source),fact(&sibling,&source)],
            "same":result.for_input(&first).map_err(|issue|format!("{issue:?}")),
            "sibling":result.for_input(&sibling).map_err(|issue|format!("{issue:?}")),
            "foreign":foreign_results,
        }),
    );
    assert_eq!(result.into_unchecked_result(), ".card { width: 2px; }");
}

#[test]
fn opaque_external_and_duplicate_language_policies_remain_explicit() {
    let arena = Allocator::default();
    let opaque = "<template><div /></template><style lang='opaque'>raw @input</style>";
    let owner = Vue.observe_descriptor(&arena, opaque, options());
    let style = owner.admitted().unwrap().styles().next().unwrap();
    assert!(matches!(
        OriginalPreprocessorInput::from_style(style),
        Err(PreprocessorInputIssue::Language)
    ));
    for (attrs, issue) in [
        (
            "lang='scss' src='./external.scss'",
            DescriptorIssueCode::ExternalSource,
        ),
        (
            "lang='sass' lang='scss'",
            DescriptorIssueCode::DuplicateAttribute,
        ),
    ] {
        let source = format!("<template><div /></template><style {attrs}>$gap: 2px;</style>");
        let arena = Allocator::default();
        let owner = Vue.observe_descriptor(&arena, &source, options());
        let refusal = owner.admitted().unwrap_err();
        assert!(refusal.issues().iter().any(|found| found.code == issue));
    }
}

#[cfg(feature = "original-style-bindings")]
#[test]
fn binding_queries_keep_existing_original_file_spans_and_prefix_recovery() {
    let source = "<!-- 雪😀 -->\r\n<template><div /></template><style lang='less'>@gap: 2px; .a { width: v-bind( 'size.w' ); content: 'v-bind(hidden)'; height: v-bind(open; }</style>";
    let arena = Allocator::default();
    let owner = Vue.observe_descriptor(&arena, source, options());
    let style = owner.admitted().unwrap().styles().next().unwrap();
    let input = OriginalPreprocessorInput::from_style(style)
        .unwrap()
        .unwrap();
    let calls = input.binding_calls().collect::<Vec<_>>();
    assert_eq!(calls, style.binding_calls().collect::<Vec<_>>());
    assert_eq!(calls.len(), 1);
    let call = calls.first().unwrap();
    assert_eq!(call.call.slice(source), "v-bind( 'size.w' )");
    assert_eq!(call.argument.slice(source), "size.w");
    assert!(input.block().contains_block_span(call.call));
    assert!(input.block().contains_block_span(call.argument));
    record(
        "unit-bindings",
        json!({
            "schema":"vize-upstream-unit-v1","kind":"bindings","id":"unit-bindings","source":source,
            "facts":[fact(&input,source)],
            "calls":calls.iter().map(|call|json!({"call":[call.call.start,call.call.end],"argument":[call.argument.start,call.argument.end],"expression":call.expression})).collect::<Vec<_>>(),
            "legacyCalls":style.binding_calls().map(|call|json!({"call":[call.call.start,call.call.end],"argument":[call.argument.start,call.argument.end],"expression":call.expression})).collect::<Vec<_>>(),
        }),
    );
}
