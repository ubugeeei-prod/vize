use super::Rules;
use crate::{Severity, plugin_batch::document::PluginDocument};
use serde_json::json;
use vize_shared_lib::FxHashMap;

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

#[test]
fn v2_reports_and_fixes_target_one_part_of_an_interpolation_run() {
    let source = "<template><p>Hi {{ t('known') }} {{t('block')}}</p></template>";
    let document = PluginDocument::build(source, "Run.vue").unwrap();
    let node = document
        .nodes
        .iter()
        .find(|node| node.kind == "ui.interpolation")
        .unwrap();
    let rules = Rules::V2 {
        id: "i18n/no-missing-keys",
        severity: Severity::Error,
        messages: FxHashMap::from_iter([("missing".into(), "Missing key.".into())]),
        docs: None,
        safe_fixes: false,
    };
    let spans = (0..4)
        .map(|part| {
            let reports = json!([{"node":node.id,"part":part,"messageId":"missing"}]);
            let found = rules.map(&document, &reports).unwrap();
            source.get(found[0].start as usize..found[0].end as usize)
        })
        .collect::<Vec<_>>();
    assert_eq!(
        spans,
        [
            Some("Hi "),
            Some("t('known')"),
            Some(" "),
            Some("t('block')")
        ]
    );
    let reports = json!([{"node":node.id,"part":1,"messageId":"missing","fix":"t('other')"}]);
    let found = rules.map(&document, &reports).unwrap();
    assert_eq!(
        found[0].fix.as_ref().unwrap().apply(source),
        "<template><p>Hi {{ t('other') }} {{t('block')}}</p></template>"
    );
    for part in [json!(4), json!(-1), json!("1"), json!(1.5)] {
        let reports = json!([{"node":node.id,"part":part,"messageId":"missing"}]);
        assert!(rules.map(&document, &reports).is_err());
    }
    let both = json!([{"node":node.id,"part":0,"attribute":"x","messageId":"missing"}]);
    assert!(rules.map(&document, &both).is_err());
}

#[test]
fn v2_part_reports_on_a_single_mustache_target_its_expression_only() {
    let source = "<template><p>{{  label  }}</p><b :x=\"y\" /></template>";
    let document = PluginDocument::build(source, "One.vue").unwrap();
    let rules = Rules::V2 {
        id: "team/rule",
        severity: Severity::Warning,
        messages: FxHashMap::from_iter([("m".into(), "M.".into())]),
        docs: None,
        safe_fixes: false,
    };
    let report = |kind: &str, part: u32| {
        let node = document
            .nodes
            .iter()
            .find(|node| node.kind == kind)
            .unwrap();
        rules.map(
            &document,
            &json!([{"node":node.id,"part":part,"messageId":"m"}]),
        )
    };
    let found = report("ui.interpolation", 0).unwrap();
    assert_eq!(
        source.get(found[0].start as usize..found[0].end as usize),
        Some("label")
    );
    assert!(report("ui.interpolation", 1).is_err());
    assert!(report("ui.bind", 0).is_err());
}
