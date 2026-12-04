//! Identical auxiliary public-context capture on the exact old/new products.
#[path = "root_match_context_observer/fixtures.rs"]
mod fixtures;

use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{hint::black_box, path::Path, time::Instant};
use tower_lsp::lsp_types::Url;
use vize_maestro::{ide::IdeContext, server::ServerState};

#[cfg(not(root_match_context_instrumented))]
#[global_allocator]
static ALLOCATOR: std::alloc::System = std::alloc::System;
#[cfg(root_match_context_instrumented)]
#[global_allocator]
static ALLOCATOR: davinci_harness::alloc::CountingAllocator<std::alloc::System> =
    davinci_harness::alloc::CountingAllocator::system();

#[derive(serde::Serialize)]
struct Metrics {
    calls: Option<u64>,
    peak_bytes_over_start: Option<u64>,
    live_bytes_change: Option<i64>,
}

fn window<T>(run: impl FnOnce() -> T) -> (T, Metrics) {
    #[cfg(root_match_context_instrumented)]
    {
        let before = davinci_harness::alloc::stats().live_bytes;
        let (value, metrics) = davinci_harness::alloc::measure_returning(run);
        let metrics = metrics.expect("instrumented allocator installed");
        let after = davinci_harness::alloc::stats().live_bytes;
        (
            value,
            Metrics {
                calls: Some(metrics.calls),
                peak_bytes_over_start: Some(metrics.peak_bytes_over_start),
                live_bytes_change: Some(
                    i64::try_from(after).unwrap() - i64::try_from(before).unwrap(),
                ),
            },
        )
    }
    #[cfg(not(root_match_context_instrumented))]
    {
        (
            run(),
            Metrics {
                calls: None,
                peak_bytes_over_start: None,
                live_bytes_change: None,
            },
        )
    }
}

fn packet(context: &IdeContext<'_>) -> Value {
    json!({"offset":context.offset,"uri":context.uri.as_str(),"content":context.content.as_str(),
        "block_type":format!("{:?}",context.block_type),"has_virtual_docs":context.virtual_docs.is_some()})
}

fn state(dir: &Path, enabled: bool) -> ServerState {
    let state = ServerState::new();
    if enabled {
        state.load_workspace_config(dir);
    }
    state
}

fn capture(dir: &Path) -> Value {
    let cases = fixtures::cases();
    let mut rows = Vec::new();
    for (id, source) in &cases {
        let uri = Url::from_file_path(dir.join(format!("{id}.vue"))).unwrap();
        for enabled in [false, true] {
            let state = state(dir, enabled);
            for completion in [false, true] {
                let packets: Vec<_> = (0..=source.len() + 1)
                    .map(|offset| {
                        let context = if completion {
                            IdeContext::testing_completion(&state, &uri, offset, source.clone())
                        } else {
                            IdeContext::testing(&state, &uri, offset, source.clone())
                        };
                        packet(&context)
                    })
                    .collect();
                rows.push(
                    json!({"case":id,"enabled":enabled,"completion":completion,"packets":packets}),
                );
            }
        }
    }
    json!({"schema":1,"observer":"root-match-context","cases":cases.len(),"rows":rows})
}

fn measure(dir: &Path, id: &str, enabled: bool, witness_path: &Path) -> Value {
    let bytes = std::fs::read(witness_path).unwrap();
    assert_eq!(
        Sha256::digest(&bytes).as_slice(),
        &[
            0xb9, 0x4c, 0x57, 0xc7, 0x7f, 0x47, 0x75, 0xee, 0x11, 0x31, 0x84, 0x1f, 0xb4, 0xb2,
            0xa0, 0xd0, 0xd5, 0x61, 0x60, 0xf4, 0xe7, 0xc7, 0x69, 0xaa, 0xca, 0xa6, 0x78, 0xc6,
            0xcc, 0x51, 0x2f, 0xdc,
        ]
    );
    let witness: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(
        witness["sourceRevision"],
        "ea036b317a5cc82caec22bfc930e3ededd15fd8a"
    );
    let rows = witness["rows"].as_array().unwrap();
    assert_eq!(rows.len(), 108);
    let row = rows
        .iter()
        .find(|row| row["case"] == id && row["enabled"] == enabled)
        .unwrap();
    let (_, source) = fixtures::cases()
        .into_iter()
        .find(|(name, _)| *name == id)
        .unwrap();
    let uri = Url::from_file_path(dir.join(format!("{id}.vue"))).unwrap();
    let state = state(dir, enabled);
    state
        .documents
        .open(uri.clone(), source.clone(), 1, "vue".into());
    let offset = usize::try_from(row["offset"].as_u64().unwrap()).unwrap();
    assert_eq!(row["source"], source);
    let expected = json!({"offset":offset,"uri":uri.as_str(),"content":source,
        "block_type":row["block_type"],"has_virtual_docs":row["has_virtual_docs"]});
    // Config, open-buffer construction and all serialization are outside.
    // First context includes the cold resident descriptor; its full context
    // remains alive through the elapsed-time read and is dropped afterwards.
    let start = Instant::now();
    let (cold, cold_allocations) =
        window(|| IdeContext::new(black_box(&state), black_box(&uri), black_box(offset)).unwrap());
    let cold_ns = start.elapsed().as_nanos();
    assert_eq!(packet(&cold), expected);
    black_box(&cold);
    drop(cold);
    for _ in 0..3 {
        let context = IdeContext::new(&state, &uri, offset).unwrap();
        assert_eq!(packet(&context), expected);
        drop(context);
    }
    let iterations = 512;
    let start = Instant::now();
    let ((), warm_allocations) = window(|| {
        for _ in 0..iterations {
            let context =
                IdeContext::new(black_box(&state), black_box(&uri), black_box(offset)).unwrap();
            black_box(&context);
            drop(context);
        }
    });
    let warm_ns = start.elapsed().as_nanos();
    let checked = IdeContext::new(&state, &uri, offset).unwrap();
    assert_eq!(packet(&checked), expected);
    json!({"schema":1,"observer":"root-match-context","command":"measure","case":id,"enabled":enabled,
        "allocator":if cfg!(root_match_context_instrumented){"counting-system"}else{"system"},
        "instrumented":cfg!(root_match_context_instrumented),
        "cold_ns":(!cfg!(root_match_context_instrumented)).then_some(cold_ns),
        "warm_ns":(!cfg!(root_match_context_instrumented)).then_some(warm_ns),
        "cold_allocations":cold_allocations,"warm_allocations":warm_allocations,
        "warm_iterations":iterations,"expected":expected})
}

fn main() {
    #[cfg(root_match_context_instrumented)]
    davinci_harness::alloc::mark_installed();
    let args: Vec<_> = std::env::args().skip(1).collect();
    assert!(matches!(args.len(), 2 | 5));
    let dir = Path::new(&args[1]).canonicalize().unwrap();
    assert_eq!(
        std::fs::read_to_string(dir.join("vite.config.mjs")).unwrap(),
        "export default { vue: { experimentals: { patternedTemplate: true } } };\n"
    );
    let result = match args[0].as_str() {
        "capture" => {
            assert_eq!(args.len(), 2);
            capture(&dir)
        }
        "measure" => {
            assert_eq!(args.len(), 5);
            let enabled = match args[3].as_str() {
                "enabled" => true,
                "disabled" => false,
                _ => panic!("configuration state"),
            };
            measure(&dir, &args[2], enabled, Path::new(&args[4]))
        }
        _ => panic!("unknown command"),
    };
    println!("{result}");
}
