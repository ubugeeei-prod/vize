use super::PluginDocument;

#[test]
fn interpolation_values_and_spans_in_i18n_rules() {
    let source = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/linter/plugin-interpolation-14869/Probe.vue.txt"
    ));
    let document = PluginDocument::build(source, "Probe.vue").unwrap();
    let records = document
        .nodes
        .iter()
        .filter(|node| matches!(node.kind, "ui.interpolation" | "ui.bind" | "vue.directive"))
        .map(|node| {
            (
                node.kind,
                node.value.as_deref().unwrap(),
                &source[node.start as usize..node.end as usize],
            )
        })
        .collect::<Vec<_>>();
    let adjacent = "{{ t('known') }} {{ t('blockKnown') }}";
    assert_eq!(
        records,
        [
            (
                "ui.interpolation",
                "t('template.missing')",
                "{{ t('template.missing') }}"
            ),
            (
                "ui.bind",
                "t('attribute.missing')",
                r#":title="t('attribute.missing')""#
            ),
            (
                "vue.directive",
                "'directive.missing'",
                r#"v-t="'directive.missing'""#
            ),
            ("ui.interpolation", adjacent, adjacent),
        ]
    );
}

#[test]
fn interpolation_with_static_text_is_one_record_for_the_whole_run() {
    let source = "<template><p>Before {{label}} after</p></template>";
    let document = PluginDocument::build(source, "Text.vue").unwrap();
    let records = document
        .nodes
        .iter()
        .filter(|node| matches!(node.kind, "ui.interpolation" | "ui.text"))
        .collect::<Vec<_>>();
    let [node] = records.as_slice() else {
        panic!("expected one mixed text run")
    };
    assert_eq!(node.kind, "ui.interpolation");
    assert_eq!(node.value.as_deref(), Some("Before {{ label }} after"));
    assert_eq!(
        &source[node.start as usize..node.end as usize],
        "Before {{label}} after"
    );
}

#[test]
fn interpolation_parts_range_each_expression_and_static_text_of_a_run() {
    let source = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/linter/plugin-interpolation-14869/Probe.vue.txt"
    ));
    let document = PluginDocument::build(source, "Probe.vue").unwrap();
    let parts = document
        .nodes
        .iter()
        .filter_map(|node| document.interpolation_parts(node))
        .map(|parts| {
            parts
                .into_iter()
                .map(|part| {
                    let authored = &source[part.start as usize..part.end as usize];
                    (part.value, part.dynamic, authored.to_owned())
                })
                .collect::<Vec<_>>()
        })
        .collect::<Vec<_>>();
    let dynamic = |text: &str| (text.to_owned(), true, text.to_owned());
    assert_eq!(
        parts,
        [
            vec![dynamic("t('template.missing')")],
            vec![
                dynamic("t('known')"),
                (" ".to_owned(), false, " ".to_owned()),
                dynamic("t('blockKnown')"),
            ],
        ]
    );
}

#[test]
fn interpolation_parts_keep_condensed_text_and_authored_ranges() {
    let source = "<template><p>\n  Before   {{label}}\n  after\n</p></template>";
    let document = PluginDocument::build(source, "Text.vue").unwrap();
    let node = document
        .nodes
        .iter()
        .find(|node| node.kind == "ui.interpolation")
        .unwrap();
    let parts = document.interpolation_parts(node).unwrap();
    let authored = parts
        .iter()
        .map(|part| {
            (
                part.value.as_str(),
                &source[part.start as usize..part.end as usize],
            )
        })
        .collect::<Vec<_>>();
    assert_eq!(
        authored,
        [
            (" Before ", "\n  Before   "),
            ("label", "label"),
            (" after ", "\n  after\n"),
        ]
    );
    let other = document
        .nodes
        .iter()
        .find(|node| node.kind == "ui.element")
        .unwrap();
    assert_eq!(document.interpolation_parts(other), None);
}

fn authored_parts(source: &str) -> Vec<(String, String)> {
    let document = PluginDocument::build(source, "Text.vue").unwrap();
    let node = document
        .nodes
        .iter()
        .find(|node| node.kind == "ui.interpolation")
        .unwrap();
    document
        .interpolation_parts(node)
        .unwrap()
        .into_iter()
        .map(|part| {
            (
                part.value,
                source[part.start as usize..part.end as usize].to_owned(),
            )
        })
        .collect()
}

#[test]
fn interpolation_parts_decode_static_entities() {
    let source = "<template><p>&amp; {{foo}} &lt;</p></template>";
    assert_eq!(
        authored_parts(source),
        [
            ("& ".to_owned(), "&amp; ".to_owned()),
            ("foo".to_owned(), "foo".to_owned()),
            (" <".to_owned(), " &lt;".to_owned()),
        ]
    );
}

#[test]
fn interpolation_parts_end_at_the_expression_before_a_dropped_comment() {
    let source = "<template><p>{{ foo }}<!--c-->{{ bar }}</p></template>";
    assert_eq!(
        authored_parts(source),
        [
            ("foo".to_owned(), "foo".to_owned()),
            ("bar".to_owned(), "bar".to_owned()),
        ]
    );
}

#[test]
fn interpolation_parts_range_entity_spelled_expressions_as_authored() {
    let source = "<template><p>{{ a &amp;&amp; b }} {{ c }}</p></template>";
    assert_eq!(
        authored_parts(source)
            .into_iter()
            .map(|(_, authored)| authored)
            .collect::<Vec<_>>(),
        ["a &amp;&amp; b", " ", "c"]
    );
}
