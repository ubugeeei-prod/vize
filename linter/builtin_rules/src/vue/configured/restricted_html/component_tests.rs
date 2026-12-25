use super::NoRestrictedHtmlElements;
use serde_json::json;
use vize_linter::Linter;
use vize_linter::RuleRegistry;
use vize_shared_lib::{CompactString, config::RestrictedHtmlElements};

fn linter(options: serde_json::Value) -> Linter {
    let options: RestrictedHtmlElements = serde_json::from_value(options).unwrap();
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(NoRestrictedHtmlElements::from_options(&options)));
    Linter::with_registry(registry)
}

#[test]
fn configured_raw_names_match_components_and_elements_in_every_entry_shape() {
    let source = r#"<UDashboardNavbar title="x"/><marquee>hi</marquee>"#;
    for options in [
        json!(["UDashboardNavbar", "marquee"]),
        json!([{"element":"UDashboardNavbar","message":"Use AppNavbar."}, "marquee"]),
        json!([{"element":["UDashboardNavbar","marquee"],"message":"Use a wrapper."}]),
    ] {
        let lint = linter(options);
        for input in [
            CompactString::new(source),
            CompactString::new(include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/linter/restricted-component-tags-14654/Page.vue.txt"
            ))),
        ] {
            let result = if input.starts_with("<template>") {
                lint.lint_sfc(&input, "Page.vue")
            } else {
                lint.lint_template(&input, "Page.vue")
            };
            assert_eq!(result.diagnostics.len(), 2, "{result:?}");
            for (finding, name) in result
                .diagnostics
                .iter()
                .zip(["UDashboardNavbar", "marquee"])
            {
                let start = input
                    .find(vize_shared_lib::cstr!("<{name}").as_str())
                    .unwrap() as u32;
                assert_eq!(finding.start, start);
                assert!(finding.end > finding.start);
            }
        }
    }
}

#[test]
fn matching_uses_exact_authored_names_including_special_vue_tags() {
    let lint = linter(json!([
        "UDashboardNavbar",
        "feedback-banner-host",
        "slot",
        "template",
        "component"
    ]));
    let source = r#"<udashboardnavbar/><UDashboardNavbar/><FeedbackBannerHost/><feedback-banner-host/><slot/><template v-if="ok"/><component :is="view"/>"#;
    let result = lint.lint_template(source, "Page.vue");
    assert_eq!(result.diagnostics.len(), 5, "{result:?}");
    let starts: Vec<_> = result
        .diagnostics
        .iter()
        .map(|finding| finding.start as usize)
        .collect();
    assert_eq!(
        starts,
        [
            "<UDashboardNavbar",
            "<feedback-banner-host",
            "<slot",
            "<template",
            "<component"
        ]
        .map(|tag| source.find(tag).unwrap())
    );
    assert!(
        linter(json!([]))
            .lint_template(source, "Page.vue")
            .diagnostics
            .is_empty()
    );
}
