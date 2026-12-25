//! Client side-effect tags are omitted and reported with the upstream code.

#![expect(
    clippy::disallowed_types,
    reason = "regression compares complete compiler results and source diagnostics"
)]

use vize_carton::Allocator;
use vize_compiler_vapor::{VaporCompilerOptions, compile_vapor, compile_vapor_with_diagnostics};

const MESSAGE: &str =
    "Tags with side effect (<script> and <style>) are ignored in client component templates.";

#[test]
fn client_side_effect_tags_leave_the_same_render_as_the_clean_template() {
    let report = include_str!(
        "../../../../tests/_fixtures/differential/compiler/vapor-side-effect-tags/Layout.vue.txt"
    );
    let reported = report
        .split_once("<template>")
        .expect("template")
        .1
        .split_once("</template>")
        .expect("template close")
        .0
        .trim();
    for retained in [false, true] {
        for (source, clean, ignored) in [
            (
                reported,
                "<svg><circle :class=\"c\"/></svg>",
                &["<style>"][..],
            ),
            (
                "<div><script>alert(1)</script><b>ok</b></div>",
                "<div><b>ok</b></div>",
                &["<script>"][..],
            ),
            (
                "<style>.a{}</style><p>ok</p>",
                "<p>ok</p>",
                &["<style>"][..],
            ),
            (
                "<section><template v-if=\"ok\"><style>.a{}</style><i>yes</i></template></section>",
                "<section><template v-if=\"ok\"><i>yes</i></template></section>",
                &["<style>"][..],
            ),
            (
                "<div v-pre><style>{{no}}</style><script>1</script><i>{{literal}}</i></div>",
                "<div v-pre><i>{{literal}}</i></div>",
                &["<style>", "<script>"][..],
            ),
        ] {
            let count = ignored.len();
            let allocator = Allocator::new();
            let options = VaporCompilerOptions {
                davinci_retained_lane: retained,
                ..Default::default()
            };
            let (actual, diagnostics) =
                compile_vapor_with_diagnostics(&allocator, source, options.clone());
            let expected = compile_vapor(&allocator, clean, options);
            assert_eq!(actual.code, expected.code, "{source} retained={retained}");
            assert_eq!(actual.templates, expected.templates);
            assert_eq!(actual.map, expected.map);
            assert_eq!(actual.warning_messages, expected.warning_messages);
            assert_eq!(
                actual
                    .error_messages
                    .iter()
                    .map(|message| message.as_str())
                    .collect::<Vec<_>>(),
                vec![MESSAGE; count]
            );
            assert_eq!(
                diagnostics
                    .iter()
                    .map(|error| (error.code as u16, error.message.as_str()))
                    .collect::<Vec<_>>(),
                vec![(64, MESSAGE); count]
            );
            // ElementNode locations identify the authored opening tag.
            let spans = diagnostics
                .iter()
                .map(|error| {
                    let location = error.loc.as_ref().expect("side-effect tag location");
                    source
                        .get(location.span.start as usize..location.span.end as usize)
                        .expect("complete UTF-8 diagnostic span")
                })
                .collect::<Vec<_>>();
            assert_eq!(spans, ignored);
        }
    }
}

#[test]
fn components_and_server_side_style_tags_are_preserved() {
    let allocator = Allocator::new();
    for source in ["<Style/>", "<Script/>"] {
        let result = compile_vapor(&allocator, source, Default::default());
        assert_eq!(result.error_messages, Vec::<String>::new());
    }
    let result = compile_vapor(
        &allocator,
        "<svg><style>.a{}</style></svg>",
        VaporCompilerOptions {
            ssr: true,
            ..Default::default()
        },
    );
    assert_eq!(result.error_messages, Vec::<String>::new());
    assert_eq!(result.templates, vec!["<svg><style>.a{}</style></svg>"]);
}
