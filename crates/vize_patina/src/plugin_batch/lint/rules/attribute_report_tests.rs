use super::Rules;
use crate::{Severity, plugin_batch::document::PluginDocument};
use serde_json::json;
use vize_l0::FxHashMap;

#[test]
fn v2_reports_and_fixes_target_the_static_attribute_using_host_geometry() {
    let source = "<template><Alert variant=\"subtle\" /></template>";
    let document = PluginDocument::build(source, "Alert.vue").unwrap();
    let node = document
        .nodes
        .iter()
        .find(|node| node.name.as_deref() == Some("Alert"))
        .unwrap();
    let rules = Rules::V2 {
        id: "team/no-variant",
        severity: Severity::Warning,
        messages: FxHashMap::from_iter([("remove".into(), "Remove variant.".into())]),
        docs: None,
        safe_fixes: true,
    };
    let reports = json!([{"node":node.id,"attribute":"variant","messageId":"remove","fix":""}]);
    let found = rules.map(&document, &reports).unwrap();
    assert_eq!(found.len(), 1);
    assert_eq!(
        source.get(found[0].start as usize..found[0].end as usize),
        Some("variant=\"subtle\"")
    );
    assert_eq!(
        found[0].fix.as_ref().unwrap().apply(source),
        "<template><Alert  /></template>"
    );
    for attribute in [json!("missing"), json!(false)] {
        let reports = json!([{"node":node.id,"attribute":attribute,"messageId":"remove"}]);
        assert!(rules.map(&document, &reports).is_err());
    }
}
