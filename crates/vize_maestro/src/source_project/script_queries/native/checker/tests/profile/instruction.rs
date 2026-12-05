//! Diagnostic original-query windows; no native elapsed acceptance follows.
use super::*;
use davinci_harness::instruction;

#[test]
#[ignore = "original full-query instruction attribution requires Linux x86_64 Valgrind"]
fn native_checker_original_work_instructions() {
    assert!(instruction::requested());
    alloc::mark_installed();
    instruction::initialize();
    let state = ServerState::new();
    let uri = Url::parse("file:///native/Resources.vue").unwrap();
    let orders = [
        ["control_a", "baseline_", "candidate", "control_b"],
        ["candidate", "control_b", "control_a", "baseline_"],
        ["control_b", "candidate", "baseline_", "control_a"],
        ["baseline_", "control_a", "control_b", "candidate"],
    ];
    for (name, source, fixture, roles, calls) in [
        (
            "recovery",
            include_str!("instruction/recovery.vue.txt"),
            "crates/vize_maestro/src/source_project/script_queries/native/checker/tests/profile/instruction/recovery.vue.txt",
            1,
            11,
        ),
        (
            "broken_sibling",
            include_str!("instruction/broken-sibling.vue.txt"),
            "crates/vize_maestro/src/source_project/script_queries/native/checker/tests/profile/instruction/broken-sibling.vue.txt",
            0,
            21,
        ),
    ] {
        state
            .documents
            .open(uri.clone(), source.into(), 1, "vue".into());
        let snapshot = SourceSnapshotCache::default()
            .capture(&state.documents, &uri)
            .unwrap();
        let arena = Allocator::default();
        let owner = lower_sfc_native(&arena, snapshot.source(), options());
        assert_eq!(owner.scripts().len(), roles);
        let read = |shared, native: &NativeSfcObservation<'_>| {
            if shared {
                black_box(&snapshot)
                    .script_query_products_with_diagnostics_from(
                        black_box(&state),
                        black_box(native),
                    )
                    .unwrap()
            } else {
                black_box(&snapshot)
                    .script_query_products_with_diagnostics(black_box(&state))
                    .unwrap()
            }
        };
        same(
            read(true, &owner).as_ref(),
            read(false, &owner).as_ref(),
            name,
        );
        let old = alloc::measure(|| {
            black_box(read(false, &owner));
        })
        .unwrap();
        let new = alloc::measure(|| {
            black_box(read(true, &owner));
        })
        .unwrap();
        assert_eq!(old.calls, calls);
        assert_eq!(new.calls, old.calls);
        assert_eq!(new.peak_bytes_over_start, old.peak_bytes_over_start);
        eprintln!(
            "NATIVE_CHECKER_INSTRUCTION_FIXTURE {}",
            serde_json::json!({
                "name": name, "source": source, "fixture": fixture, "source_bytes": source.len(),
                "uri": uri.as_str(), "native_roles": roles, "calls": old.calls,
                "peak_bytes_over_start": old.peak_bytes_over_start,
            })
        );
        for (block, order) in orders.iter().enumerate() {
            for arm in order {
                let shared = *arm == "candidate";
                let id = format!("native_checker_{name}_{block}_{arm}");
                instruction::record(&id, fixture, "hot_complete_query_and_returned_packet_drop");
                instruction::measure(&id, || {
                    // Keep the original resource probe's complete query and
                    // returned packet destruction inside the measured window.
                    black_box(read(black_box(shared), black_box(&owner)));
                });
            }
        }
    }
}
