//! Identical test-only overlay for the original private publication API.
//! The caller runs this exact ignored test alone in a fresh process.

use super::{IdeContext, LintEditStamp, workspace_edit};
use crate::server::ServerState;
use davinci_harness::{alloc, instruction};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::hint::black_box;
use tower_lsp::lsp_types::{TextDocumentContentChangeEvent, Url};
use vize_l0::profiler::{
    allocation_snapshot, reset_allocation_counters, set_allocation_tracking_enabled,
};
use vize_patina::TextEdit;

#[derive(Clone, Copy, PartialEq, Eq)]
enum State {
    Valid,
    InvalidFirst,
    InvalidPrefix,
    InvalidUtf8,
    WrongBody,
    Stale,
    Reopened,
}

const CASES: [(&str, bool, usize, State); 14] = [
    ("ascii-empty", false, 0, State::Valid),
    ("ascii-one", false, 1, State::Valid),
    ("ascii-sixteen", false, 16, State::Valid),
    ("ascii-128", false, 128, State::Valid),
    ("unicode-crlf-empty", true, 0, State::Valid),
    ("unicode-crlf-one", true, 1, State::Valid),
    ("unicode-crlf-sixteen", true, 16, State::Valid),
    ("unicode-crlf-128", true, 128, State::Valid),
    ("invalid-first", false, 128, State::InvalidFirst),
    (
        "valid-prefix-invalid-next",
        false,
        128,
        State::InvalidPrefix,
    ),
    ("invalid-utf8-first", true, 1, State::InvalidUtf8),
    ("wrong-body", true, 1, State::WrongBody),
    ("stale-version", true, 1, State::Stale),
    ("equal-version-reopen", true, 1, State::Reopened),
];

// The existing micro-profiling lib-test allocator is actually
// CountingAllocator<ProfilingAllocator<System>>, in indexed_cost_carrier.rs.
// Cross-check both real hook families; never infer installation from a flag.
fn allocation_window<T>(operation: impl FnOnce() -> T) -> (T, Value) {
    let before = alloc::stats();
    reset_allocation_counters();
    set_allocation_tracking_enabled(true);
    let (value, measured) = alloc::measure_returning(operation);
    let counters = allocation_snapshot();
    set_allocation_tracking_enabled(false);
    let after = alloc::stats();
    let measured = measured.expect("the actual nested lib-test allocator must be installed");
    assert_eq!(counters.allocation_failures(), 0);
    assert_eq!(measured.calls, counters.allocation_calls());
    assert_eq!(after.calls - before.calls, measured.calls);
    let live_delta = i128::from(after.live_bytes) - i128::from(before.live_bytes);
    assert_eq!(live_delta, counters.net_bytes());
    let metrics = json!({
        "calls": measured.calls,
        "reallocations": counters.realloc_calls,
        "requestedBytes": counters.requested_bytes(),
        "releasedBytes": counters.released_bytes(),
        "liveDeltaBytes": i64::try_from(live_delta).unwrap(),
        "peakBytesOverStart": measured.peak_bytes_over_start,
    });
    (value, metrics)
}

fn require_actual_allocator_hooks() {
    alloc::mark_installed();
    let ((), empty) = allocation_window(|| black_box(()));
    assert_eq!(
        empty,
        json!({"calls":0,"reallocations":0,"requestedBytes":0,
        "releasedBytes":0,"liveDeltaBytes":0,"peakBytesOverStart":0})
    );
    let (buffer, positive) = allocation_window(|| black_box(Vec::<u8>::with_capacity(257)));
    assert_eq!(buffer.capacity(), 257);
    assert_eq!(
        positive,
        json!({"calls":1,"reallocations":0,"requestedBytes":257,
        "releasedBytes":0,"liveDeltaBytes":257,"peakBytesOverStart":257})
    );
    drop(buffer);
    let (grown, reallocated) = allocation_window(|| {
        let mut buffer = Vec::<u8>::with_capacity(257);
        buffer.resize(257, 7);
        buffer.reserve(1);
        black_box(buffer)
    });
    assert_eq!(grown.capacity(), 514);
    assert_eq!(
        reallocated,
        json!({"calls":2,"reallocations":1,"requestedBytes":771,
            "releasedBytes":257,"liveDeltaBytes":514,"peakBytesOverStart":514})
    );
    drop(grown);
    let ((), released) = allocation_window(|| {
        drop(black_box(Vec::<u8>::with_capacity(257)));
    });
    assert_eq!(
        released,
        json!({"calls":1,"reallocations":0,"requestedBytes":257,
            "releasedBytes":257,"liveDeltaBytes":0,"peakBytesOverStart":257})
    );
    eprintln!(
        "VIZE_CHECKED_PLAN_ALLOCATOR {}",
        json!({
            "kind":"CountingAllocator<ProfilingAllocator<System>>",
            "empty":empty,"positive":positive,"reallocated":reallocated,
            "released":released,"actualHooksVerified":true,
            "productionAllocatorLatencyClaim":false,
        })
    );
}

fn digest(bytes: &[u8]) -> std::string::String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

#[test]
#[ignore = "run and authenticate before the product counter payload"]
fn allocator_and_instruction_controls() {
    let count_instructions = instruction::requested();
    instruction::initialize();
    require_actual_allocator_hooks();
    if count_instructions {
        let id = "versioned-lint-workspace-edit.instruction-positive";
        instruction::record(
            id,
            "crates/vize_maestro/src/ide/code_action/versioned_lint_edits/checked_plan_probe.rs",
            "known real instruction-positive; not a product measurement",
        );
        let observed = instruction::measure(id, || {
            black_box([1_u64; 64])
                .into_iter()
                .map(|value| black_box(value).wrapping_mul(3))
                .sum::<u64>()
        });
        assert_eq!(observed, 192);
    }
}

#[test]
#[ignore = "source-bound same-private-API counters; run alone with --test-threads=1"]
fn whole_workspace_edit_cost() {
    let count_instructions = instruction::requested();
    instruction::initialize();
    require_actual_allocator_hooks();
    for (label, unicode, count, outcome) in CASES {
        // All fixtures, document owners, request inputs and expected whole
        // envelopes are constructed before either product window opens.
        let (line, column, width) = if unicode {
            ("🌸α=雪;\r\n", 2, 2)
        } else {
            ("headx=tree;\r\n", 4, 1)
        };
        let body = line.repeat(128);
        let prefix = "<template>\r\n";
        let source = [prefix, &body, "</template>"].concat();
        let uri = Url::parse("file:///CheckedPlanProbe.vue").unwrap();
        let state = ServerState::new();
        state.apply_lsp_initialization_options(Some(&json!({"typecheck":false})));
        state
            .documents
            .open(uri.clone(), source.clone(), 7, "vue".into());
        let stamp = {
            let document = state.documents.get(&uri).unwrap();
            LintEditStamp {
                revision: document.revision(),
                version: document.version,
            }
        };
        let ctx = IdeContext::new(&state, &uri, 0).unwrap();
        let mut edits: Vec<TextEdit> = (0..count)
            .map(|index| {
                let row = index * 128 / count;
                let start = u32::try_from(row * line.len() + 4).unwrap();
                TextEdit::replace(start, start + width, "β")
            })
            .collect();
        match outcome {
            State::InvalidFirst => {
                edits[0].start = 1;
                edits[0].end = 0;
            }
            State::InvalidPrefix => {
                edits[1].start = edits[1].end + 1;
            }
            State::InvalidUtf8 => {
                edits[0].start = 5;
                edits[0].end = 6;
            }
            State::Stale => assert!(state.documents.apply_changes(
                &uri,
                vec![TextDocumentContentChangeEvent {
                    range: None,
                    range_length: None,
                    text: source.clone(),
                }],
                8
            )),
            State::Reopened => {
                state.documents.close(&uri);
                state
                    .documents
                    .open(uri.clone(), source.clone(), 7, "vue".into());
            }
            State::Valid | State::WrongBody => {}
        }
        let supplied_body = if outcome == State::WrongBody {
            body.replacen('α', "β", 1)
        } else {
            body.clone()
        };
        let expected = (outcome == State::Valid).then(|| {
            let expected_edits: Vec<Value> = (0..count)
                .map(|index| {
                    let line = u32::try_from(1 + index * 128 / count).unwrap();
                    json!({"range":{"start":{"line":line,"character":column},
                    "end":{"line":line,"character":column+1}},"newText":"β"})
                })
                .collect();
            json!({"documentChanges":[{"textDocument":{"uri":uri,"version":7},
                "edits":expected_edits}]})
        });
        let input = json!({"sourceSha256":digest(source.as_bytes()),
            "suppliedBodySha256":digest(supplied_body.as_bytes()),
            "editsSha256":digest(&serde_json::to_vec(&edits).unwrap()),
            "sourceBytes":source.len(),"bodyStart":prefix.len(),"editCount":edits.len()});
        let run = || {
            workspace_edit(
                black_box(&ctx),
                black_box(stamp),
                black_box(&supplied_body),
                black_box(prefix.len()),
                black_box(&edits),
            )
        };
        let id = ["versioned-lint-workspace-edit.", label].concat();
        let (actual, metrics) = if count_instructions {
            instruction::record(
                &id,
                "crates/vize_maestro/src/ide/code_action/versioned_lint_edits/checked_plan_probe.rs",
                "whole private workspace_edit; setup/serialization/result-drop excluded",
            );
            (instruction::measure(&id, run), Value::Null)
        } else {
            allocation_window(run)
        };
        // Keep the returned value alive through the complete counter window;
        // validation, serialization and destruction happen only afterwards.
        let packet = actual
            .as_ref()
            .map(|edit| serde_json::to_value(edit).unwrap());
        assert_eq!(packet, expected, "whole envelope or refusal: {label}");
        assert_eq!(state.documents.text(&uri).unwrap(), source);
        eprintln!(
            "VIZE_CHECKED_PLAN_OBSERVATION {}",
            json!({
                "case":label,"input":input,"mode":if count_instructions {"instructions"} else {"allocations"},
                "metrics":metrics,"wholePacket":packet,"qualified":false,
                "scope":"fixed same-private-API counters; no whole-RPC/latency/full-migration credit",
            })
        );
        drop(actual);
    }
}
