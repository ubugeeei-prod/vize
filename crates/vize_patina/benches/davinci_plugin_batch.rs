//! Instruction probes for the native half of one plugin lint pass.
//!
//! A JS plugin rule costs `vize lint` three native steps per document: lower
//! the SFC to records and build the rule's batch, encode the sidecar request,
//! and map the rule's reports back to authored spans. Each probe measures one
//! step over the shared harness `large.vue` (see its PROVENANCE.md) for one
//! v2 rule. A rule that visits no record of the document must cost no batch.
//! JavaScript time is outside these windows; the receipt of `vize lint
//! --profile` reports it.

#![expect(
    clippy::expect_used,
    clippy::indexing_slicing,
    reason = "the bench asserts its plan and fixture shape by panicking"
)]

use criterion::{Criterion, criterion_group};
use davinci_harness::stage::bench_stage_with_metrics;
use serde_json::{Value, json};
use vize_carton::config::plugin_plan::verify_plugin_plan;
use vize_l0::{FxHashMap, cstr};
use vize_patina::plugin_batch::lint::PluginLintJobs;

const FIXTURE: &str = "fixture:tools/benchmarks/crates/davinci_harness/fixtures/large.vue";
const SOURCE: &str =
    include_str!("../../../tools/benchmarks/crates/davinci_harness/fixtures/large.vue");

/// One `bench/rule` v2 rule visiting `visit`, enabled at its default level.
fn jobs(visit: &[&str]) -> PluginLintJobs {
    let plan = json!({
        "claims": [{ "key": "lint.rule:bench/rule", "owner": "bench" }],
        "planSchema": 1,
        "plugins": [{
            "after": [],
            "apiVersion": 2,
            "backend": "js",
            "before": [],
            "cacheInputs": [],
            "capabilities": [{
                "data": {
                    "defaultLevel": "warn",
                    "demands": [],
                    "docs": "",
                    "documents": ["template"],
                    "fixable": "none",
                    "id": "rule",
                    "messages": { "m": "Message." },
                    "options": {},
                    "visit": visit,
                },
                "id": "lint.rule",
                "key": "bench/rule",
                "required": true,
                "schemaVersion": 1,
            }],
            "fingerprint": "0".repeat(64),
            "index": 0,
            "name": "bench",
            "options": {},
            "permissions": [],
            "skipped": [],
            "stability": "experimental",
            "supports": {
                "outputs": ["ssr", "vapor", "vdom"],
                "runtimes": ["bun", "node"],
                "vue": ["2", "3"],
            },
            "version": "1.0.0",
        }],
    });
    let verified = verify_plugin_plan(&plan, None).expect("the bench plan verifies");
    PluginLintJobs::plan(&verified, &FxHashMap::default(), "lint")
        .expect("the bench plan admits lint")
        .expect("the bench rule is enabled")
}

/// The sidecar's answer to `request`: one report per visited record.
fn answer(request: &[u8]) -> Vec<u8> {
    let request: Value = serde_json::from_slice(request).expect("the request is JSON");
    let jobs: Vec<Value> = request["jobs"]
        .as_array()
        .expect("jobs")
        .iter()
        .map(|job| {
            let documents: Vec<Value> = job["documents"]
                .as_array()
                .expect("documents")
                .iter()
                .map(|document| {
                    // A batch is a JSON value, or a string packet before v2 batches travelled raw.
                    let batch = match &document["batch"] {
                        Value::String(text) => serde_json::from_str(text).expect("a batch is JSON"),
                        batch => batch.clone(),
                    };
                    let reports: Vec<Value> = batch["nodes"]
                        .as_array()
                        .expect("nodes")
                        .iter()
                        .map(|node| json!({ "messageId": "m", "node": node["id"] }))
                        .collect();
                    json!({ "file": document["file"], "reports": reports })
                })
                .collect();
            json!({
                "capability": job["capability"],
                "documents": documents,
                "jsNs": 0,
                "key": job["key"],
                "plugin": job["plugin"],
            })
        })
        .collect();
    serde_json::to_vec(&json!({ "digest": request["digest"], "jobs": jobs })).expect("encodes")
}

fn davinci_plugin_batch(criterion: &mut Criterion) {
    let visited = jobs(&["ui.bind", "ui.interpolation", "vue.directive"]);
    bench_stage_with_metrics(
        criterion,
        &cstr!("patina_plugin_rule_lower_large"),
        FIXTURE,
        |window| {
            window
                .measure(|| visited.lower(SOURCE, "large.vue"))
                .is_ok()
        },
    );
    let lowered = visited
        .lower(SOURCE, "large.vue")
        .expect("lowers")
        .expect("represents large.vue");
    bench_stage_with_metrics(
        criterion,
        &cstr!("patina_plugin_rule_request_large"),
        FIXTURE,
        |window| window.measure(|| visited.request(&[&lowered])).is_ok(),
    );
    let response = answer(&visited.request(&[&lowered]).expect("encodes"));
    bench_stage_with_metrics(
        criterion,
        &cstr!("patina_plugin_rule_answer_large"),
        FIXTURE,
        |window| {
            window
                .measure(|| visited.answers(&response, &[&lowered]))
                .is_ok()
        },
    );
    let unvisited = jobs(&["vue.cloak"]);
    bench_stage_with_metrics(
        criterion,
        &cstr!("patina_plugin_rule_lower_unvisited_large"),
        FIXTURE,
        |window| {
            window
                .measure(|| unvisited.lower(SOURCE, "large.vue"))
                .is_ok()
        },
    );
}

criterion_group!(davinci_plugin_batch_group, davinci_plugin_batch);
davinci_harness::main!(davinci_plugin_batch_group);
