use super::Rules;
use crate::plugin_batch::batch::{PluginSpec, build_v2_batch};
use crate::plugin_batch::document::PluginDocument;
use crate::plugin_batch::facts::REGISTRY;
use crate::{LintDiagnostic, Severity};
use serde_json::{Value, json};
use vize_shared_lib::FxHashMap;
use vize_shared_lib::analysis::AnalysisManager;

const PROBE: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/linter/plugin-interpolation-14869/Probe.vue.txt"
));

fn rules(severity: Severity) -> Rules {
    Rules::V2 {
        id: "i18n/no-missing-keys",
        severity,
        messages: FxHashMap::from_iter([("missing".into(), "'{key}' is missing.".into())]),
        docs: None,
        safe_fixes: true,
    }
}

fn node(document: &PluginDocument, kind: &str, nth: usize) -> u32 {
    document
        .nodes
        .iter()
        .filter(|node| node.kind == kind)
        .nth(nth)
        .unwrap()
        .id
}

fn authored<'s>(source: &'s str, found: &LintDiagnostic) -> &'s str {
    source
        .get(found.start as usize..found.end as usize)
        .unwrap()
}

#[test]
fn v2_batches_carry_schema_records_with_interpolation_parts() {
    let document = PluginDocument::build(PROBE, "Probe.vue").unwrap();
    let visit = ["ui.interpolation".to_owned(), "ui.element".to_owned()];
    let spec = PluginSpec {
        name: "i18n",
        version: "1",
        fingerprint: "f",
        visit: Some(&visit),
        demands: &[],
    };
    let built = build_v2_batch(&document, &spec, &mut AnalysisManager::new(&REGISTRY)).unwrap();
    let batch: Value = serde_json::from_str(&built.json).unwrap();
    let nodes = batch["nodes"].as_array().unwrap();
    assert_eq!(
        nodes[0],
        json!({"id": 0, "kind": "ui.element", "name": "p", "attrs": []})
    );
    let runs: Vec<&Value> = nodes
        .iter()
        .filter(|node| node["kind"] == "ui.interpolation")
        .map(|node| &node["parts"])
        .collect();
    assert_eq!(
        runs,
        [
            &json!([{"dynamic": true, "value": "t('template.missing')"}]),
            &json!([
                {"dynamic": true, "value": "t('known')"},
                {"dynamic": false, "value": " "},
                {"dynamic": true, "value": "t('blockKnown')"},
            ]),
        ]
    );
}

#[test]
fn v2_ranges_narrow_an_authored_value_in_utf16_units() {
    let document = PluginDocument::build(PROBE, "Probe.vue").unwrap();
    let rules = rules(Severity::Error);
    let map = |report: Value| rules.map(&document, &json!([report]));
    let bind = node(&document, "ui.bind", 0);
    let run = node(&document, "ui.interpolation", 1);
    let directive = node(&document, "vue.directive", 0);
    let data = json!({"key": "k"});
    let found =
        map(json!({"node": bind, "range": [3, 20], "messageId": "missing", "data": data})).unwrap();
    assert_eq!(authored(PROBE, &found[0]), "attribute.missing");
    let found = map(
        json!({"node": run, "part": 2, "range": [3, 13], "messageId": "missing", "data": data}),
    )
    .unwrap();
    assert_eq!(authored(PROBE, &found[0]), "blockKnown");
    let found =
        map(json!({"node": directive, "range": [1, 18], "messageId": "missing", "data": data}))
            .unwrap();
    assert_eq!(authored(PROBE, &found[0]), "directive.missing");
    for refused in [
        json!({"node": bind, "range": [3, 99], "messageId": "missing", "data": data}),
        json!({"node": bind, "range": [5, 3], "messageId": "missing", "data": data}),
        json!({"node": run, "range": [0, 1], "messageId": "missing", "data": data}),
        json!({"node": node(&document, "ui.element", 0), "range": [0, 1], "messageId": "missing", "data": data}),
    ] {
        assert!(map(refused).is_err());
    }
    let emoji = "<template><p :title=\"'😀' + x\" /></template>";
    let document = PluginDocument::build(emoji, "E.vue").unwrap();
    let bind = node(&document, "ui.bind", 0);
    let report = |range: Value| {
        rules.map(
            &document,
            &json!([{"node": bind, "range": range, "messageId": "missing", "data": data}]),
        )
    };
    assert_eq!(authored(emoji, &report(json!([1, 3])).unwrap()[0]), "😀");
    assert!(report(json!([1, 2])).is_err());
}

#[test]
fn v2_edits_severities_and_missing_data_map_or_refuse() {
    let document = PluginDocument::build(PROBE, "Probe.vue").unwrap();
    let run = node(&document, "ui.interpolation", 1);
    let data = json!({"key": "blockKnown"});
    let report = json!({
        "node": run, "part": 2, "messageId": "missing", "data": data, "severity": "warn",
        "edits": [
            {"node": run, "part": 2, "range": [3, 13], "text": "known"},
            {"node": run, "part": 0, "text": "t('x')"},
        ],
    });
    let found = rules(Severity::Error)
        .map(&document, &json!([report]))
        .unwrap();
    assert_eq!(found[0].severity, Severity::Warning);
    assert_eq!(found[0].message.as_str(), "'blockKnown' is missing.");
    let fixed = found[0].fix.as_ref().unwrap().apply(PROBE);
    assert_eq!(
        fixed.lines().nth(12),
        Some("  <p>{{ t('x') }} {{ t('known') }}</p>")
    );
    let overlapping = json!({
        "node": run, "messageId": "missing", "data": data,
        "edits": [
            {"node": run, "part": 2, "text": "a"},
            {"node": run, "part": 2, "range": [0, 1], "text": "b"},
        ],
    });
    for refused in [
        overlapping,
        json!({"node": run, "messageId": "missing"}),
        json!({"node": run, "messageId": "missing", "data": data, "severity": "error"}),
        json!({"node": run, "messageId": "missing", "data": data, "edits": []}),
        json!({"node": run, "messageId": "missing", "data": data, "fix": "a", "edits": []}),
    ] {
        assert!(
            rules(Severity::Error)
                .map(&document, &json!([refused]))
                .is_err()
        );
    }
}
