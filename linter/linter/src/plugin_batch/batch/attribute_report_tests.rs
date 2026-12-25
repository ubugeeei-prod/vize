use super::{diagnostics, valid_cached};
use crate::plugin_batch::document::PluginDocument;
use serde_json::json;

const SOURCE: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/linter/plugin-static-attribute-14658/Alert.vue.txt"
));

#[test]
fn static_attribute_reports_and_fixes_keep_exact_authored_geometry_and_cache_anchors() {
    let document = PluginDocument::build(SOURCE, "Alert.vue").unwrap();
    let node = document
        .nodes
        .iter()
        .find(|node| node.name.as_deref() == Some("Alert"))
        .unwrap();
    let reports = json!([{"rule":"no-variant","node":node.id,"attribute":"variant","message":"Remove variant.","fix":"variant=\"solid\""}]);
    let mut found =
        diagnostics(&document, "team", &serde_json::to_string(&reports).unwrap()).unwrap();
    let finding = &found[0];
    assert_eq!(found.len(), 1);
    assert_eq!(
        SOURCE.get(finding.start as usize..finding.end as usize),
        Some("variant=\"subtle\"")
    );
    assert_eq!(
        (
            finding.start,
            finding.end,
            finding.line,
            finding.column,
            finding.end_line,
            finding.end_column
        ),
        (44, 60, 2, 29, 2, 45)
    );
    let mut fixed = vize_shared_lib::String::from(SOURCE);
    fixed.replace_range(
        finding.start as usize..finding.end as usize,
        finding.fix.as_deref().unwrap(),
    );
    assert_eq!(
        fixed,
        "<!-- head -->\n<template><Alert title=\"🙂\" variant=\"solid\" disabled :tone=\"tone\" /></template>\n"
    );
    assert!(valid_cached(&document, "team", &found));
    found[0].start += 1;
    assert!(!valid_cached(&document, "team", &found));
}

#[test]
fn absent_or_bound_attributes_cannot_be_fabricated_as_static_report_targets() {
    let document = PluginDocument::build(SOURCE, "Alert.vue").unwrap();
    let node = document
        .nodes
        .iter()
        .find(|node| node.name.as_deref() == Some("Alert"))
        .unwrap();
    for attribute in ["tone", "missing"] {
        let reports =
            json!([{"rule":"no-variant","node":node.id,"attribute":attribute,"message":"x"}]);
        assert!(diagnostics(&document, "team", &serde_json::to_string(&reports).unwrap()).is_err());
    }
    let reports = json!([{"rule":"no-variant","node":node.id,"message":"x"}]);
    let found = diagnostics(&document, "team", &serde_json::to_string(&reports).unwrap()).unwrap();
    assert_eq!(
        SOURCE.get(found[0].start as usize..found[0].end as usize),
        Some("<Alert title=\"🙂\" variant=\"subtle\" disabled :tone=\"tone\" />")
    );
}
