//! Opt-in observation of the immutable records copied by configuration admission.

use super::{ConfigurationObservation, ConfigurationObservations};
use std::{hint::black_box, time::Instant};

#[test]
#[ignore = "source-pinned optimized A/B observation"]
fn profile_configuration_record_copies() {
    let output = std::env::var_os("VIZE_CONFIGURATION_COPY_PROFILE")
        .expect("explicit observation output path");
    // Measure owner creation before allocation-heavy copy loops can warm the allocator.
    let admission = profile_stable_admission();
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path().canonicalize().unwrap();
    let loaded = crate::server::state::config::host::load_lsp_config_snapshot(Some(&root));
    let mut rows = Vec::new();
    for count in [0, 8, 128, 1024] {
        let paths = (0..count)
            .map(|index| {
                let path = root.join(vize_l0::cstr!("input-{index}.json"));
                std::fs::write(&path, vize_l0::cstr!("{{\"value\":{index}}}").as_bytes()).unwrap();
                path
            })
            .collect::<Vec<_>>();
        let observations = ConfigurationObservations::capture(&paths);
        let record =
            ConfigurationObservation::initial(&loaded, &loaded, observations, true, None, false);
        let expected_paths = record.paths();
        assert!(record.changes().is_empty());
        let mut elapsed_ns = Vec::new();
        for _ in 0..31 {
            let started = Instant::now();
            for _ in 0..128 {
                black_box(black_box(&record).clone());
            }
            elapsed_ns.push(started.elapsed().as_nanos());
        }
        let mut constructor_elapsed_ns = Vec::new();
        for _ in 0..31 {
            // Prepare independent owned inputs before the timed constructor.
            let inputs = (0..32)
                .map(|_| record.input_observations().clone())
                .collect::<Vec<_>>();
            let started = Instant::now();
            for observations in inputs {
                black_box(ConfigurationObservation::initial(
                    &loaded,
                    &loaded,
                    observations,
                    true,
                    None,
                    false,
                ));
            }
            constructor_elapsed_ns.push(started.elapsed().as_nanos());
        }
        let retained = record.clone();
        let mut changed_paths = Vec::new();
        if let Some(path) = paths.first() {
            std::fs::write(path, "{\"value\":\"changed\"}").unwrap();
            assert_eq!(retained.changes(), vec![path.clone()]);
            assert_eq!(record.changes(), retained.changes());
            changed_paths.push(path.clone());
        }
        assert_eq!(retained.paths(), expected_paths);
        rows.push(serde_json::json!({
            "inputs": count,
            "copies_per_sample": 128,
            "elapsed_ns": elapsed_ns,
            "constructor_operations_per_sample": 32,
            "constructor_elapsed_ns": constructor_elapsed_ns,
            "paths": expected_paths.iter().map(|path| path.strip_prefix(&root).unwrap()).collect::<Vec<_>>(),
            "changed_paths": changed_paths.iter().map(|path| path.strip_prefix(&root).unwrap()).collect::<Vec<_>>(),
        }));
    }
    std::fs::write(
        output,
        serde_json::to_vec_pretty(&serde_json::json!({
            "schema": "vize.configuration-record-copies.v1",
            "scope": "immutable record copies and configuration admission; no native query or complete LSP latency claim",
            "rows": rows,
            "admission": admission,
        }))
        .unwrap(),
    )
    .unwrap();
}

fn profile_stable_admission() -> serde_json::Value {
    use futures::executor::block_on;
    use std::sync::Arc;

    let (directory, state, a, b) = super::super::tests::fixture();
    let root = directory.path().canonicalize().unwrap();
    let started = Instant::now();
    let first = state.document_project_state(&a).unwrap();
    let sibling = state.document_project_state(&b).unwrap();
    let cold_owner_ns = started.elapsed().as_nanos();
    for _ in 0..3 {
        assert!(
            block_on(state.refresh_document_configuration_async(&a))
                .errors
                .is_empty()
        );
    }
    let first = state.document_project_state(&a).unwrap_or(first);
    let generation = state.project_routing_generation();
    let mut elapsed_ns = Vec::new();
    for _ in 0..31 {
        let started = Instant::now();
        for _ in 0..32 {
            let result = block_on(state.refresh_document_configuration_async(&a));
            assert!(result.errors.is_empty());
            assert!(result.documents.is_empty());
            assert_eq!(result.checked_roots, [root.join("packages/a")]);
            black_box(result);
        }
        elapsed_ns.push(started.elapsed().as_nanos());
    }
    assert_eq!(state.project_routing_generation(), generation);
    assert!(Arc::ptr_eq(
        &first,
        &state.document_project_state(&a).unwrap()
    ));
    assert!(Arc::ptr_eq(
        &sibling,
        &state.document_project_state(&b).unwrap()
    ));
    assert!(!first.has_corsa_bridge());
    let records = state.configuration_records().len();
    std::fs::write(
        root.join("packages/a/vite.config.mjs"),
        "export default {vue:{languageServer:{hover:true}}};",
    )
    .unwrap();
    assert!(
        block_on(state.refresh_document_configuration_async(&a))
            .errors
            .is_empty()
    );
    let changed = state.document_project_state(&a).unwrap();
    assert!(changed.lsp_features().hover);
    assert!(!Arc::ptr_eq(&first, &changed));
    assert!(Arc::ptr_eq(
        &sibling,
        &state.document_project_state(&b).unwrap()
    ));
    serde_json::json!({
        "scope": "two isolated packages, unchanged physical configuration validated at each operation, followed by a real changed-policy admission",
        "cold_owner_ns": cold_owner_ns,
        "operations_per_sample": 32,
        "elapsed_ns": elapsed_ns,
        "records": records,
        "stable_owner_retained": true,
        "changed_owner_replaced": true,
        "unaffected_sibling_retained": true,
        "native_backend_started": false,
    })
}
