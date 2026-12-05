//! Unbuilt review proposal: complete public Canon assembly, never a private filter.
//! Input preparation/JSON IO and final output destruction are outside the window.
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::hint::black_box;
use vize_canon::ImportSourceMap;
use vize_canon::projection::{
    AssembledDiagnostic, AssembledOrigin, AssemblyPolicy, AuthoredSource, FinishedDiagnostic,
    ProjectedDocument, assemble_diagnostics,
};

// The reviewed harness overlay only reexports its existing MiMalloc and
// optional valgrind_requests dependencies. No product manifest/profile edits.
#[cfg(not(canon_assembly_instrumented))]
#[global_allocator]
static ALLOCATOR: davinci_harness::CanonNormalAllocator = davinci_harness::CanonNormalAllocator;
#[cfg(canon_assembly_instrumented)]
#[global_allocator]
static ALLOCATOR: davinci_harness::alloc::CountingAllocator =
    davinci_harness::alloc::CountingAllocator::mimalloc();

const INPUT_SHA: &str = "b9af08d08351eeed74936b5eba63a227a15e0925e76ea54ac3bb047d48a381b4";
const OLD: &str = "efbb9f64224fcfedea5ad3d39dd02bed3af7af6d";

fn digest(bytes: &[u8]) -> String {
    let mut encoded = String::with_capacity(64);
    for &byte in Sha256::digest(bytes).as_slice() {
        encoded.push(char::from(b"0123456789abcdef"[usize::from(byte >> 4)]));
        encoded.push(char::from(b"0123456789abcdef"[usize::from(byte & 15)]));
    }
    encoded
}

fn inputs(file: &str) -> Value {
    let bytes = std::fs::read(file).unwrap();
    assert_eq!(digest(&bytes), INPUT_SHA);
    let value: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(
        value["schema"],
        "vize.canon.template-directive-public-inputs"
    );
    assert_eq!(value["version"], 1);
    assert_eq!(value["cases"].as_array().unwrap().len(), 81);
    value
}

fn finished(case: &Value) -> Vec<FinishedDiagnostic<Value>> {
    let source = case["source"].as_str().unwrap();
    case["finished"]
        .as_array()
        .unwrap()
        .iter()
        .map(|item| {
            let start = usize::try_from(item["start"].as_u64().unwrap()).unwrap();
            let end = usize::try_from(item["end"].as_u64().unwrap()).unwrap();
            assert!(source.get(start..end).is_some());
            FinishedDiagnostic {
                document: 0,
                start,
                end,
                code: Some(u32::try_from(item["code"].as_u64().unwrap()).unwrap()),
                severity: Some(u8::try_from(item["severity"].as_u64().unwrap()).unwrap()),
                message: item["message"].as_str().unwrap().into(),
                payload: item["payload"].clone(),
            }
        })
        .collect()
}

fn packet(values: Vec<AssembledDiagnostic<Value>>) -> Value {
    Value::Array(
        values
            .into_iter()
            .map(|value| {
                let origin = match value.origin {
                    AssembledOrigin::Checker(payload) => {
                        json!({"kind":"Checker","payload":payload})
                    }
                    AssembledOrigin::MissingVueImport(payload) => {
                        json!({"kind":"MissingVueImport","payload":payload})
                    }
                    AssembledOrigin::UnusedExpectation => json!({"kind":"UnusedExpectation"}),
                    AssembledOrigin::GeneratedGiveUp(payload) => {
                        json!({"kind":"GeneratedGiveUp","payload":payload})
                    }
                };
                json!({"start":value.start,"end":value.end,"code":value.code,
                    "severity":value.severity,"message":value.message,"origin":origin})
            })
            .collect(),
    )
}

fn authored<'a>(source: &'a str, guard: &str) -> AuthoredSource<'a> {
    match guard {
        "vue" => AuthoredSource::vue(source),
        "script-guard-disabled" => AuthoredSource::script(source),
        _ => panic!("unknown explicit guard mode"),
    }
}

fn capture(input: &Value, guard: &str) -> Value {
    let rows: Vec<_> = input["cases"]
        .as_array()
        .unwrap()
        .iter()
        .map(|case| {
            let source = case["source"].as_str().unwrap();
            let map = ImportSourceMap::empty();
            let documents = [ProjectedDocument {
                generated: source,
                import_map: &map,
                mapping: None,
                tsx: false,
            }];
            let result = assemble_diagnostics(
                &authored(source, guard),
                &documents,
                finished(case),
                AssemblyPolicy {
                    report_unused: case["reportUnused"].as_bool().unwrap(),
                },
            );
            json!({"id":case["id"],"originalInput":case,"publicDiagnosticPacket":packet(result)})
        })
        .collect();
    json!({"schema":"vize.canon.assembly-cost-public-capture","version":1,"guard":guard,"rows":rows})
}

// Match the owning instruction.rs boundary: start does not rewrite the
// already-running basic block. Retain this call and every callee in total Ir.
#[inline(never)]
fn run_once<T>(routine: impl FnOnce() -> T) -> T {
    core::hint::black_box(routine())
}

#[cfg(canon_assembly_instrumented)]
fn instructions<T>(routine: impl FnOnce() -> T) -> T {
    davinci_harness::valgrind_requests::callgrind::start_instrumentation();
    davinci_harness::valgrind_requests::callgrind::zero_stats();
    let value = run_once(routine);
    davinci_harness::valgrind_requests::callgrind::stop_instrumentation();
    value
}

fn measure(args: &[String]) -> Value {
    assert_eq!(args.len(), 7);
    let input = inputs(&args[0]);
    let index: usize = args[1].parse().unwrap();
    let guard = &args[2];
    let mode = &args[3];
    let warm = match args[4].as_str() {
        "cold" => false,
        "warm" => true,
        _ => panic!("thermal mode"),
    };
    let witness_bytes = std::fs::read(&args[5]).unwrap();
    assert_eq!(digest(&witness_bytes), args[6]);
    let witness: Value = serde_json::from_slice(&witness_bytes).unwrap();
    assert_eq!(witness["sourceSha"], OLD);
    assert_eq!(witness["inputSha256"], INPUT_SHA);
    assert_eq!(witness["guard"], *guard);
    let row = &witness["rows"][index];
    let case = &input["cases"][index];
    assert_eq!(row["id"], case["id"]);
    assert_eq!(row["originalInput"], *case);
    let source = case["source"].as_str().unwrap();
    let authored = authored(source, guard);
    let map = ImportSourceMap::empty();
    let documents = [ProjectedDocument {
        generated: source,
        import_map: &map,
        mapping: None,
        tsx: false,
    }];
    let policy = AssemblyPolicy {
        report_unused: case["reportUnused"].as_bool().unwrap(),
    };
    // Every warmup is the same complete public call and output destruction.
    // No source loading, JSON conversion or private helper substitutes for it.
    if warm {
        for _ in 0..16 {
            drop(black_box(assemble_diagnostics(
                &authored,
                &documents,
                finished(case),
                policy,
            )));
        }
    }
    let supplied = finished(case); // caller-owned input construction, untimed
    let once = || {
        assemble_diagnostics(
            black_box(&authored),
            black_box(&documents),
            black_box(supplied),
            policy,
        )
    };
    #[cfg(not(canon_assembly_instrumented))]
    let (result, elapsed_ns, allocation) = {
        assert_eq!(mode, "time");
        let start = std::time::Instant::now();
        let result = run_once(once);
        (result, Some(start.elapsed().as_nanos()), None::<Value>)
    };
    #[cfg(canon_assembly_instrumented)]
    let (result, elapsed_ns, allocation) = {
        assert!(matches!(mode.as_str(), "alloc" | "ir"));
        if mode == "alloc" {
            let before = davinci_harness::alloc::stats().live_bytes;
            let (result, metrics) = davinci_harness::alloc::measure_returning(|| run_once(once));
            let after = davinci_harness::alloc::stats().live_bytes;
            let metrics = metrics.unwrap();
            let allocation = json!({"calls":metrics.calls,"peakBytesOverStart":metrics.peak_bytes_over_start,
                "liveBytesChange":i64::try_from(after).unwrap()-i64::try_from(before).unwrap()});
            (result, None::<u128>, Some(allocation))
        } else {
            (instructions(once), None::<u128>, None::<Value>)
        }
    };
    // The entire actual returned vector is still alive after timer/counter stop.
    // Full JSON conversion, exact packet comparison, printing and final drop
    // occur after that stop; all intermediate destruction inside the API stays in.
    black_box(&result);
    let complete_packet = packet(result);
    assert_eq!(complete_packet, row["publicDiagnosticPacket"]);
    json!({"schema":"vize.canon.assembly-cost-observation","version":1,
        "index":index,"id":case["id"],"guard":guard,"mode":mode,"warm":warm,
        "warmups":if warm {16} else {0},"apiCallsInWindow":1,
        "allocator":if cfg!(canon_assembly_instrumented){"counting-mimalloc"}else{"mimalloc"},
        "elapsedNs":elapsed_ns,"allocation":allocation,
        "originalInput":case,"publicDiagnosticPacket":complete_packet})
}

fn main() {
    let args: Vec<_> = std::env::args().skip(1).collect();
    #[cfg(canon_assembly_instrumented)]
    {
        assert_eq!(
            davinci_harness::instruction::requested(),
            args.first().is_some_and(|s| s == "measure") && args.get(4).is_some_and(|s| s == "ir")
        );
        davinci_harness::alloc::mark_installed();
        davinci_harness::instruction::initialize();
    }
    let result = match args.first().map(String::as_str) {
        Some("capture") => {
            assert_eq!(args.len(), 3);
            capture(&inputs(&args[1]), &args[2])
        }
        Some("measure") => measure(&args[1..]),
        _ => panic!("only explicit capture/measure commands are supported"),
    };
    println!("{result}");
}
