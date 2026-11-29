//! A repaired value maps only bytes it kept, each to the same authored bytes.
//!
//! The repair moves the kept bytes in the generated text (its `any` grouping)
//! and away from the authored start (trimmed whitespace, regrouped
//! delimiters). A consumer that reads one offset for the other maps generated
//! text onto the wrong authored bytes, so every same-length mapping inside a
//! repaired value is compared byte for byte with the source it claims.

use std::path::Path;

use crate::batch::generate_vue_content_mapper_transform;

const SCRIPT: &str = "<script setup lang=\"ts\">\nimport Child from './Child.vue';\nlet count = 1; const ready = true; const items = [1];\nfunction run(_value?: number): boolean { return true; }\n</script>\n";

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
    // Consumers that map the kept bytes onto the whole value: every
    // same-length mapping they emit must still be the identity.
    for (template, value) in [
        ("<p>{{   run(count }}</p>", "  run(count "),
        ("<p :title=\"\trun(count\">t</p>", "\trun(count"),
        ("<Child :label=\"  run(count\" />", "  run(count"),
        ("<p v-show=\"  ready &&\"></p>", "  ready &&"),
        (
            "<p v-for=\"item in   run(count\" :key=\"String(item)\" />",
            "  run(count",
        ),
    ] {
        kept_byte_mappings(template, value);
    }
    // Consumers that slice the authored value by the repair's offsets map the
    // kept bytes themselves, after leading whitespace and the `any` grouping.
    for (template, value) in [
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
