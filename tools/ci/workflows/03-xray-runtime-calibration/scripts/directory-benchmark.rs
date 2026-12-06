//! Diagnostic-only module appended identically to each real source revision.
#![expect(clippy::disallowed_macros, reason = "benchmark packets and assertions")]
use super::{TypeSourceSnapshot, directory_index::Probe};
use std::{
    hint::black_box,
    path::PathBuf,
    time::{Duration, Instant},
};

#[repr(C)]
struct Timespec {
    seconds: i64,
    nanos: i64,
}
unsafe extern "C" {
    fn clock_gettime(clock: i32, value: *mut Timespec) -> i32;
    fn sched_getcpu() -> i32;
}
fn cpu_ns() -> u64 {
    let mut v = Timespec {
        seconds: 0,
        nanos: 0,
    };
    // SAFETY: Linux x86_64 CLOCK_THREAD_CPUTIME_ID and writable POSIX timespec.
    assert_eq!(unsafe { clock_gettime(3, &raw mut v) }, 0);
    assert!(v.seconds >= 0 && (0..1_000_000_000).contains(&v.nanos));
    v.seconds as u64 * 1_000_000_000 + v.nanos as u64
}
fn emit(row: serde_json::Value) {
    println!("DIRPAIR {row}");
}

#[test]
#[ignore = "manual optimized paired Blacksmith comparison"]
fn measure_actual_directory_work() {
    assert!(cfg!(all(target_os = "linux", target_arch = "x86_64")));
    // SAFETY: sched_getcpu takes no pointers; taskset pins this test thread.
    assert_eq!(unsafe { sched_getcpu() }, 0);
    let root = PathBuf::from(std::env::var_os("DIRECTORY_CORPUS_ROOT").unwrap());
    let start = Instant::now();
    let cpu = cpu_ns();
    std::thread::sleep(Duration::from_millis(50));
    let sleep_cpu = cpu_ns() - cpu;
    let sleep_wall = start.elapsed().as_nanos();
    assert!(sleep_wall >= 50_000_000 && u128::from(sleep_cpu) < sleep_wall / 4);
    let start = Instant::now();
    let cpu = cpu_ns();
    let mut sink = 0_u64;
    while start.elapsed() < Duration::from_millis(50) {
        sink = black_box(sink.wrapping_add(1));
    }
    let busy_cpu = cpu_ns() - cpu;
    assert!(busy_cpu > 10_000_000);
    emit(
        serde_json::json!({"kind":"controls","probedDirectorySizeBytes":std::mem::size_of::<super::directory_index::ProbedDirectory>(),"sleepCpuNs":sleep_cpu,"sleepWallNs":sleep_wall.to_string(),"busyCpuNs":busy_cpu,"sink":sink}),
    );
    for entries in [16, 256, 2000, 4000, 4096, 10_000] {
        let directory = root.join(format!("entries-{entries}"));
        let names: Vec<_> = (0..2048)
            .map(|i| {
                let mut name = format!("Pad{:05}.ts", i % entries);
                if entries == 2000 {
                    name.push_str(&"x".repeat(128 - name.len()));
                }
                name
            })
            .collect();
        for request in [false, true] {
            for probes in [1, 4, 5, 32, 64, 65, 256, 2048] {
                let query = || {
                    let snapshot = if request {
                        TypeSourceSnapshot::for_request()
                    } else {
                        TypeSourceSnapshot::default()
                    };
                    let mut correct = 0;
                    for name in &names[..probes] {
                        correct += usize::from(
                            snapshot.probe_in(black_box(&directory), black_box(name.as_ref()))
                                == Probe::Found(directory.join(name)),
                        );
                    }
                    correct
                };
                for _ in 0..3 {
                    assert_eq!(query(), probes);
                }
                for sample in 0..5 {
                    let wall = Instant::now();
                    let cpu = cpu_ns();
                    let mut correct = 0;
                    for _ in 0..50 {
                        correct += black_box(query());
                    }
                    let cpu = cpu_ns() - cpu;
                    let wall = wall.elapsed().as_nanos();
                    assert_eq!(correct, 50 * probes);
                    emit(
                        serde_json::json!({"kind":"sample","operation":"probe_in","entries":entries,"request":request,"probes":probes,"sample":sample,"iterations":50,"correct":correct,"cpuNs":cpu,"wallNs":wall.to_string()}),
                    );
                }
            }
        }
        for (case, imports) in [
            ("inline", 0),
            ("value-import", 0),
            ("one-type-import", 1),
            ("eight-type-imports", 8),
        ] {
            let prefix = if case == "value-import" {
                "import Peer from './Peer.vue';\n".to_owned()
            } else {
                (0..imports)
                    .map(|i| format!("import type {{P{i}}} from './types{i}.ts';\n"))
                    .collect::<String>()
            };
            let props = if imports == 0 {
                "{message:string;count:number}".to_owned()
            } else {
                (0..imports)
                    .map(|i| format!("P{i}"))
                    .collect::<Vec<_>>()
                    .join(" & ")
            };
            let source = format!(
                "<script setup lang=\"ts\">{prefix}type Props={props}; const p=defineProps<Props>();</script><template><div>{{{{p}}}}</div></template>"
            );
            let descriptor = crate::parse_sfc(&source, crate::SfcParseOptions::default()).unwrap();
            let filename = directory.join("Host.vue").to_string_lossy().into_owned();
            let expected = if imports == 0 { 2 } else { imports };
            let query = || {
                let world = crate::croquis::resolve_descriptor_type_world(
                    black_box(&descriptor),
                    black_box(&filename),
                )
                .unwrap();
                let properties = world.resolve_properties("Props");
                let correct = properties.complete && properties.properties.len() == expected;
                black_box(properties);
                black_box(world);
                correct
            };
            assert!(query());
            let world =
                crate::croquis::resolve_descriptor_type_world(&descriptor, &filename).unwrap();
            let properties = world.resolve_properties("Props");
            emit(
                serde_json::json!({"kind":"oracle","entries":entries,"case":case,"source":source,"worldDebug":format!("{world:?}"),"propertiesDebug":format!("{properties:?}"),"modules":world.modules.len(),"complete":properties.complete}),
            );
            for sample in 0..5 {
                let wall = Instant::now();
                let cpu = cpu_ns();
                let mut correct = 0;
                for _ in 0..50 {
                    correct += usize::from(black_box(query()));
                }
                let cpu = cpu_ns() - cpu;
                let wall = wall.elapsed().as_nanos();
                assert_eq!(correct, 50);
                emit(
                    serde_json::json!({"kind":"sample","operation":"descriptor_world_and_properties","entries":entries,"case":case,"sample":sample,"iterations":50,"correct":correct,"cpuNs":cpu,"wallNs":wall.to_string()}),
                );
            }
        }
    }
}

#[test]
#[ignore = "manual syscall and hardware-counter observation, never a timing sample"]
fn trace_actual_world_queries() {
    let root = PathBuf::from(std::env::var_os("DIRECTORY_CORPUS_ROOT").unwrap());
    let entries: usize = std::env::var("DIRECTORY_TRACE_ENTRIES")
        .unwrap()
        .parse()
        .unwrap();
    let imports: usize = std::env::var("DIRECTORY_TRACE_IMPORTS")
        .unwrap()
        .parse()
        .unwrap();
    let prefix = (0..imports)
        .map(|i| format!("import type {{P{i}}} from './types{i}.ts';\n"))
        .collect::<String>();
    let props = if imports == 0 {
        "{message:string;count:number}".to_owned()
    } else {
        (0..imports)
            .map(|i| format!("P{i}"))
            .collect::<Vec<_>>()
            .join(" & ")
    };
    let source = format!(
        "<script setup lang=\"ts\">{prefix}type Props={props};const p=defineProps<Props>();</script>"
    );
    let descriptor = crate::parse_sfc(&source, crate::SfcParseOptions::default()).unwrap();
    let filename = root
        .join(format!("entries-{entries}/Host.vue"))
        .to_string_lossy()
        .into_owned();
    for iteration in 0..50 {
        let world = crate::croquis::resolve_descriptor_type_world(
            black_box(&descriptor),
            black_box(&filename),
        )
        .unwrap();
        let properties = world.resolve_properties("Props");
        assert!(properties.complete);
        assert_eq!(
            properties.properties.len(),
            if imports == 0 { 2 } else { imports }
        );
        if iteration == 0 {
            println!(
                "DIRTRACE {}",
                serde_json::json!({"entries":entries,"imports":imports,"source":source,"worldDebug":format!("{world:?}"),"propertiesDebug":format!("{properties:?}"),"iterations":50,"probedDirectorySizeBytes":std::mem::size_of::<super::directory_index::ProbedDirectory>()})
            );
        }
        black_box(properties);
        black_box(world);
    }
}
