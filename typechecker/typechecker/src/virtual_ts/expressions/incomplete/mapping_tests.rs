//! A repaired value maps only bytes it kept, each to the same authored bytes.
//!
//! The repair moves the kept bytes in the generated text (its `any` grouping)
//! and away from the authored start (trimmed whitespace, regrouped
//! delimiters). A consumer that reads one offset for the other maps generated
//! text onto the wrong authored bytes, so every same-length mapping inside a
//! repaired value is compared byte for byte with the source it claims.

use std::path::Path;

use vize_carton::String;
use vize_croquis::{Analyzer, AnalyzerOptions};

use crate::batch::generate_vue_content_mapper_transform;
use crate::virtual_ts::{
    VirtualTsOptions, generate_virtual_ts_with_offsets_and_checks,
    types::{VirtualTsCheckOptions, VirtualTsGenerationOptions},
};

const SCRIPT: &str = "<script setup lang=\"ts\">\nimport Child from './Child.vue';\nlet count = 1; const ready = true; const foo = { bar: 1 }; const vFocus = {};\nfunction run(_value?: number): boolean { return true; }\n</script>\n";

/// Returns how many same-length mappings the value keeps.
fn kept_byte_mappings(template: &str, value: &str) -> usize {
    let source = vize_carton::cstr!("{SCRIPT}<template>\n{template}\n</template>\n");
    let value_start = source.find(value).expect("authored value");
    let value_end = value_start + value.len();
    let transformed =
        generate_vue_content_mapper_transform(Path::new("App.vue"), &source).expect("transform");
    let mut inside = 0;
    for span in &transformed.mappings {
        let [generated, length, original, original_length, _, _] = span.0;
        // Anchors of unequal length (a diagnostic owner over the whole value)
        // carry no byte-for-byte claim; same-length spans claim identity.
        if original < value_start
            || original + original_length > value_end
            || length == 0
            || length != original_length
        {
            continue;
        }
        inside += 1;
        assert_eq!(
            transformed.text.get(generated..generated + length),
            source.get(original..original + original_length),
            "{template}: mapping {:?}",
            span.0
        );
    }
    inside
}

#[test]
fn every_consumer_maps_kept_bytes_at_their_authored_offsets() {
    for (template, value) in [
        ("<p>{{   foo. }}</p>", "  foo. "),
        ("<p :title=\"\tfoo.\">t</p>", "\tfoo."),
        ("<Child :label=\"  foo.\" />", "  foo."),
        ("<slot :label=\"  foo.\" />", "  foo."),
        ("<p v-focus=\" foo.\" />", " foo."),
        ("<p :[foo.]=\"1\" />", "foo."),
        ("<p v-if=\" foo.\" />", " foo."),
        ("<p v-for=\"item in   foo.\" :key=\"1\" />", "  foo."),
        (
            "<p v-if=\"ready\" /><p v-else-if=\"  ready ||\" />",
            "  ready ||",
        ),
        (
            "<p v-if=\"ready\" /><p v-else-if=\"\trun(count\" />",
            "\trun(count",
        ),
        ("<button @click=\"  count +\" />", "  count +"),
        ("<button @click=\"  run(count\" />", "  run(count"),
        ("<Child @save=\" run(count\" />", " run(count"),
    ] {
        assert!(
            kept_byte_mappings(template, value) > 0,
            "{template}: no mapping keeps authored bytes"
        );
    }
}

const TEMPLATE_OFFSET: usize = 10_000;

/// Every generated span mapped inside `value`, with the authored bytes it
/// starts at, as the batch checker and the language server read the rows.
fn value_rows(template: &str, value: &str, checks: VirtualTsCheckOptions) -> Vec<(String, String)> {
    let script = "import Child from './Child.vue'; import { vFocus } from './focus'; const foo = { bar: 'a' }; let count = 1; const ready = true; function run(_value?: number): boolean { return true; }";
    let allocator = vize_carton::Allocator::new();
    let (root, _) = vize_armature::parse(&allocator, template);
    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    analyzer.analyze_script_setup(script);
    analyzer.analyze_template(&root);
    let output = generate_virtual_ts_with_offsets_and_checks(
        &analyzer.finish(),
        Some(script),
        Some(&root),
        0,
        TEMPLATE_OFFSET as u32,
        &VirtualTsOptions::default(),
        VirtualTsGenerationOptions {
            check_options: checks,
            ..Default::default()
        },
    );
    let start = TEMPLATE_OFFSET + template.find(value).expect("authored value");
    let end = start + value.len();
    output
        .mapping
        .spans()
        .iter()
        .flat_map(|row| {
            std::iter::once((&row.gen_range, &row.src_range)).chain(
                row.sub_spans
                    .iter()
                    .map(|span| (&span.gen_range, &span.src_range)),
            )
        })
        .filter(|(_, authored)| start <= authored.start && authored.end <= end)
        .map(|(generated, authored)| {
            (
                String::from(output.code.get(generated.clone()).expect("generated span")),
                String::from(
                    template
                        .get(authored.start - TEMPLATE_OFFSET..authored.end - TEMPLATE_OFFSET)
                        .expect("authored span"),
                ),
            )
        })
        .collect()
}

#[test]
fn every_row_pairs_the_kept_bytes_with_their_authored_offset() {
    let defaults = VirtualTsCheckOptions::default();
    let vapor = VirtualTsCheckOptions {
        vapor: true,
        ..defaults
    };
    let unchecked_props = VirtualTsCheckOptions {
        check_props: false,
        ..defaults
    };
    for (template, value, checks, expected) in [
        // Generic statement.
        (
            "<p>{{ foo. }}</p>",
            "foo.",
            defaults,
            &[("foo.", "foo.")][..],
        ),
        (
            "<p>{{ /* c */ foo. }}</p>",
            "/* c */ foo.",
            defaults,
            &[("foo.", "foo.")],
        ),
        (
            "<p v-show=\"  ready &&\" />",
            "  ready &&",
            defaults,
            &[("ready", "ready &&")],
        ),
        // Native prop check.
        (
            "<p :title=\"  foo.\" />",
            "  foo.",
            defaults,
            &[("foo.", "foo.")],
        ),
        (
            "<p :title=\"\trun(count\" />",
            "\trun(count",
            defaults,
            &[("run", "run(count")],
        ),
        // Component prop check and the props literal of its inference call.
        (
            "<Child :label=\" foo.\" />",
            " foo.",
            defaults,
            &[("foo.", "foo."), ("foo.", "foo."), ("foo.", "foo.")],
        ),
        (
            "<Child :label=\" foo.\" @save=\"run\" />",
            " foo.",
            defaults,
            &[
                ("foo.", "foo."),
                ("foo.", "foo."),
                ("foo.", "foo."),
                ("foo.", "foo."),
            ],
        ),
        (
            "<Child class=\"a\" :class=\" foo.\" />",
            " foo.",
            defaults,
            &[("foo.", "foo."), ("foo.", "foo."), ("foo.", "foo.")],
        ),
        // Component `ref` value without prop checks.
        (
            "<Child :ref=\" (el) => foo.\" />",
            " (el) => foo.",
            unchecked_props,
            &[("(el) => foo.", "(el) => foo.")],
        ),
        // Custom directive value, runtime and Vapor.
        (
            "<p v-focus=\" foo.\" />",
            " foo.",
            defaults,
            &[("value", " foo."), ("foo.", "foo.")],
        ),
        (
            "<p v-focus=\" foo.\" />",
            " foo.",
            vapor,
            &[("foo.", "foo.")],
        ),
        // Dynamic argument.
        (
            "<p :[foo.]=\"1\" />",
            "[foo.]",
            defaults,
            &[("(foo.", "[foo.]"), ("foo.", "foo."), ("", "]")],
        ),
        // Slot outlet prop.
        (
            "<slot :label=\" foo.\" />",
            " foo.",
            defaults,
            &[("foo.", "foo.")],
        ),
        // `v-for` source.
        (
            "<p v-for=\"item in   foo.\" :key=\"1\" />",
            "  foo.",
            defaults,
            &[("foo.", "foo.")],
        ),
        // Conditions.
        (
            "<p v-if=\" foo.\" />",
            " foo.",
            defaults,
            &[("foo.", "foo.")],
        ),
        (
            "<p v-if=\"ready\" /><p v-else-if=\"  foo.\" />",
            "  foo.",
            defaults,
            &[("foo.", "foo.")],
        ),
        (
            "<p v-if=\"  ready &&\" />",
            "  ready &&",
            defaults,
            &[("ready", "ready &&")],
        ),
        (
            "<p v-if=\"ready\" /><p v-else-if=\" run(foo.bar[0]\" />",
            " run(foo.bar[0]",
            defaults,
            &[("run", "run")],
        ),
        (
            "<button @click=\" run(foo.bar[0]\" />",
            " run(foo.bar[0]",
            defaults,
            &[("run", "run")],
        ),
        (
            "<p :title=\" ( foo + )\" />",
            " ( foo + )",
            unchecked_props,
            &[("foo", "foo + )")],
        ),
        (
            "<p v-if=\"ready\"><b v-if=\" run(count\" /></p>",
            " run(count",
            defaults,
            &[],
        ),
        // Event handlers.
        (
            "<button @click=\"  foo.\" />",
            "  foo.",
            defaults,
            &[("foo.", "foo.")],
        ),
        (
            "<Child @save=\" run(count\" />",
            " run(count",
            defaults,
            &[("run", "run")],
        ),
    ] {
        let actual = value_rows(template, value, checks);
        let actual: Vec<_> = actual
            .iter()
            .map(|(generated, authored)| (generated.as_str(), authored.as_str()))
            .collect();
        assert_eq!(actual, expected, "{template}");
    }
}
