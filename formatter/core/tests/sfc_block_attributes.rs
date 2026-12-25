#![expect(clippy::expect_used, reason = "tests assert by panicking")]
use std::borrow::Cow;

use vize_formatter::{FormatOptions, format_sfc};
use vize_ir_l1::container::vue::boundary::split_blocks;
use vize_shared_lib::{FxHashMap, String};

type BlockAttrs<'a> = FxHashMap<Cow<'a, str>, Cow<'a, str>>;

fn decoded_quote_entities(value: &str) -> String {
    value.replace("&quot;", "\"").replace("&#39;", "'").into()
}

fn assert_quote_values_preserved(before: &BlockAttrs<'_>, after: &BlockAttrs<'_>) {
    for name in ["data-single", "data-double", "data-both"] {
        let before = before.get(name).expect("source attribute must be parsed");
        let after = after
            .get(name)
            .expect("formatted attribute must still be parsed");
        assert_eq!(
            decoded_quote_entities(after),
            decoded_quote_entities(before),
            "attribute value changed for {name}"
        );
    }
}

/// Root block roles and attributes in source order, from the L1 container walk.
fn root_block_attrs(source: &str) -> Vec<(String, BlockAttrs<'_>)> {
    let mut blocks = Vec::new();
    split_blocks(source, |block| {
        let name = core::str::from_utf8(block.tag_name).expect("tag names are ASCII");
        let role = if block.attrs.contains_key("setup") {
            String::from("script setup")
        } else {
            String::from(name)
        };
        blocks.push((role, block.attrs));
        true
    })
    .expect("SFC must split");
    blocks
}

fn snapshot_bytes(name: &str, output: &str) {
    insta::with_settings!({prepend_module_to_snapshot => false}, {
        insta::assert_binary_snapshot!(name, output.as_bytes().to_vec());
    });
}

#[test]
fn line_terminators_around_root_attribute_values_are_whitespace() {
    // `lang\n="ts"` once printed as `lang="" "ts"`, `lang=html\r` kept the
    // CR in the value and turned the template opaque, and authored attribute
    // order fell back to the canonical order.
    let source = "<script lang\n=\n\"ts\" setup>\nconst a: number = 1\n</script>\n\n<template data-x\n=\ny lang=html\r>\n<p>{{ a }}</p>\n</template>\n";
    for (sort_attributes, script, template) in [
        (
            true,
            "<script setup lang=\"ts\">",
            "<template lang=\"html\" data-x=\"y\">",
        ),
        (
            false,
            "<script lang=\"ts\" setup>",
            "<template data-x=\"y\" lang=\"html\">",
        ),
    ] {
        let options = FormatOptions {
            sort_attributes,
            ..FormatOptions::default()
        };
        let first = format_sfc(source, &options).expect("source SFC must format");
        let expected = [
            script,
            "\nconst a: number = 1;\n</script>\n\n",
            template,
            "\n  <p>{{ a }}</p>\n</template>\n",
        ]
        .concat();
        assert_eq!(first.code, expected, "sort_attributes: {sort_attributes}");
    }
}

#[test]
fn root_block_attributes_escape_quotes_and_preserve_parse_results() {
    let source = r#"<script data-single="a'b" data-double='a"b' data-both="a'b &quot;c&quot;">
const classic = 1
</script>

<script setup data-single="a'b" data-double='a"b' data-both="a'b &quot;c&quot;">
const setup = 1
</script>

<template data-single="a'b" data-double='a"b' data-both="a'b &quot;c&quot;">
<div>content</div>
</template>

<style data-single="a'b" data-double='a"b' data-both="a'b &quot;c&quot;">
.root { color: red; }
</style>

<i18n data-single="a'b" data-double='a"b' data-both="a'b &quot;c&quot;">
{"content":"Content"}
</i18n>
"#;
    let options = FormatOptions::default();

    let first = format_sfc(source, &options).expect("source SFC must format");
    snapshot_bytes("history_sfc_block_attribute_quotes.txt", &first.code);
    let second = format_sfc(&first.code, &options).expect("formatted SFC must reformat");

    assert_eq!(first.code, second.code, "formatting must be idempotent");

    let serialized_attrs = r#"data-both="a'b &quot;c&quot;" data-double='a"b' data-single="a'b""#;
    assert_eq!(
        first.code.matches(serialized_attrs).count(),
        5,
        "script, script setup, template, style, and custom roots must share safe serialization"
    );

    let before = root_block_attrs(source);
    let after = root_block_attrs(&first.code);
    let roles = ["script", "script setup", "template", "style", "i18n"];
    assert_eq!(
        before
            .iter()
            .map(|(role, _)| role.as_str())
            .collect::<Vec<_>>(),
        roles
    );
    assert_eq!(
        after
            .iter()
            .map(|(role, _)| role.as_str())
            .collect::<Vec<_>>(),
        roles,
        "formatted SFC must keep every root block"
    );

    for ((_, before), (_, after)) in before.iter().zip(&after) {
        assert_quote_values_preserved(before, after);
    }
}
