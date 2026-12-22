//! An authored expression that does not parse is a compile error wherever the
//! template holds it. Written out as is, it would make the module unparsable
//! and hide the author's mistake behind the bundler's own syntax error.

use super::{VaporCompilerOptions, compile_vapor};
use vize_carton::Allocator;

/// Each stage that rejects an expression adds its own detail to this message.
const ERROR_PREFIX: &str = "Error parsing JavaScript expression: ";

const PLACES: &[&str] = &[
    "<p>{{ EXPR }}</p>",
    "<p>a {{ EXPR }}</p>",
    "<p>{{ ok }} {{ EXPR }}</p>",
    "<p>{{ ok }}<b />{{ EXPR }}</p>",
    r#"<p :title="EXPR" />"#,
    r#"<p :class="EXPR" />"#,
    r#"<p :style="EXPR" />"#,
    r#"<p :[key]="EXPR" />"#,
    r#"<p v-bind="EXPR" />"#,
    r#"<p v-html="EXPR" />"#,
    r#"<p v-text="EXPR" />"#,
    r#"<p v-show="EXPR" />"#,
    r#"<p v-focus="EXPR" />"#,
    r#"<p :ref="EXPR" />"#,
    r#"<p @click="EXPR" />"#,
    r#"<p @click="ok; EXPR" />"#,
    r#"<p v-if="EXPR" />"#,
    r#"<p v-if="ok" /><p v-else-if="EXPR" />"#,
    r#"<p v-for="item in EXPR" />"#,
    r#"<p v-for="item in list" :key="EXPR" />"#,
    r#"<Card :title="EXPR" />"#,
    r#"<Card v-bind="EXPR" />"#,
    r#"<Card @open="EXPR" />"#,
    r#"<Card>{{ ok }} {{ EXPR }}</Card>"#,
    r#"<Card><template #body="{ row }">{{ row }} {{ EXPR }}</template></Card>"#,
    r#"<component :is="EXPR" />"#,
    r#"<slot :row="EXPR" />"#,
];

fn errors(source: &str, is_ts: bool) -> (std::vec::Vec<vize_carton::String>, bool) {
    let allocator = Allocator::new();
    let options = VaporCompilerOptions {
        prefix_identifiers: true,
        is_ts,
        ..Default::default()
    };
    let result = compile_vapor(&allocator, source, options);
    let messages = (result.error_messages.iter())
        .map(|message| vize_carton::String::from(message.as_str()))
        .collect();
    (messages, result.code.is_empty())
}

#[test]
fn an_unparsable_expression_is_an_error_in_every_place() {
    let mut missed = std::vec::Vec::new();
    for place in PLACES {
        for is_ts in [false, true] {
            for invalid in ["count +", "count.", "(count", "count )"] {
                let source = place.replace("EXPR", invalid);
                let (messages, no_code) = errors(&source, is_ts);
                let reported = !messages.is_empty()
                    && (messages.iter()).all(|message| message.starts_with(ERROR_PREFIX));
                if !reported || !no_code {
                    missed.push((source, is_ts, messages, no_code));
                }
            }
        }
    }
    assert_eq!(missed, []);
}

#[test]
fn a_valid_expression_in_the_same_places_compiles() {
    let mut rejected = std::vec::Vec::new();
    for place in PLACES {
        for is_ts in [false, true] {
            for valid in ["count + 1", "count?.[0]", "a < b", "`x${count}`"] {
                let source = place.replace("EXPR", valid);
                let actual = errors(&source, is_ts);
                if actual != (std::vec![], false) {
                    rejected.push((source, is_ts, actual));
                }
            }
        }
    }
    assert_eq!(rejected, []);
}
