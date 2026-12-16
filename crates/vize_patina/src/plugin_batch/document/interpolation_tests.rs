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
