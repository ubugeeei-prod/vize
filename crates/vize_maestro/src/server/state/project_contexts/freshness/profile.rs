//! Opt-in observation of the immutable records copied by configuration admission.

use super::{ConfigurationObservation, ConfigurationObservations};
use std::{hint::black_box, time::Instant};

#[test]
#[ignore = "source-pinned optimized A/B observation"]
fn profile_configuration_record_copies() {
    let output = std::env::var_os("VIZE_CONFIGURATION_COPY_PROFILE")
        .expect("explicit observation output path");
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path().canonicalize().unwrap();
    let loaded = crate::server::state::config::host::load_lsp_config_snapshot(Some(&root));
    let mut rows = Vec::new();
    for count in [0, 8, 128, 1024] {
        let paths = (0..count)
            .map(|index| {
                let path = root.join(format!("input-{index}.json"));
                std::fs::write(&path, format!("{{\"value\":{index}}}")).unwrap();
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
            "paths": expected_paths.iter().map(|path| path.strip_prefix(&root).unwrap()).collect::<Vec<_>>(),
            "changed_paths": changed_paths.iter().map(|path| path.strip_prefix(&root).unwrap()).collect::<Vec<_>>(),
        }));
    }
    std::fs::write(
        output,
        serde_json::to_vec_pretty(&serde_json::json!({
            "schema": "vize.configuration-record-copies.v1",
            "scope": "immutable admission record copies only; not complete LSP latency",
            "rows": rows,
        }))
        .unwrap(),
    )
    .unwrap();
}
