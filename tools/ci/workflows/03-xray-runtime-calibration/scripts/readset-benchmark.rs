//! Diagnostic-only child module injected after the unmodified real implementation.
#![expect(clippy::disallowed_macros, reason = "benchmark JSON and assertions")]
use super::ContextFingerprint;
use std::hint::black_box;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use vize_carton::{FxHashMap, cstr};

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
    let mut value = Timespec {
        seconds: 0,
        nanos: 0,
    };
    // SAFETY: Blacksmith Linux x86_64 uses this POSIX timespec layout. Clock 3
    // is CLOCK_THREAD_CPUTIME_ID; the initialized object is writable for the call.
    assert_eq!(unsafe { clock_gettime(3, &raw mut value) }, 0);
    assert!(value.seconds >= 0 && (0..1_000_000_000).contains(&value.nanos));
    value.seconds as u64 * 1_000_000_000 + value.nanos as u64
}
fn capture(root: &Path, overlays: &FxHashMap<PathBuf, &str>) -> ContextFingerprint {
    ContextFingerprint::capture(
        &root.join("Host.vue"),
        "host",
        overlays,
        Default::default(),
        &Default::default(),
        None,
        None,
    )
}

#[test]
#[ignore = "manual same-host optimized actual-function comparison only"]
fn benchmark_overlay_readsets() {
    assert!(cfg!(all(target_os = "linux", target_arch = "x86_64")));
    let root = PathBuf::from(std::env::var_os("READSET_CORPUS_ROOT").unwrap());
    // SAFETY: Linux sched_getcpu takes no pointers and reports this thread.
    assert_eq!(unsafe { sched_getcpu() }, 0);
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
    assert!(busy_cpu > 1_000_000);
    println!(
        "READSET {}",
        serde_json::json!({"kind":"controls","sleepCpuNs":sleep_cpu,"sleepWallNs":sleep_wall.to_string(),"busyCpuNs":busy_cpu,"sink":sink,"clock":"Linux CLOCK_THREAD_CPUTIME_ID"})
    );
    for (name, open, closed) in [
        ("many-open", 10_000, 1),
        ("few-open-large-read-set", 1, 10_000),
        ("balanced", 1_000, 1_000),
    ] {
        let mut before = FxHashMap::default();
        before.insert(root.join("Host.vue"), "host");
        before.insert(root.join("Dependency.vue"), "dependency");
        for index in 0..open {
            before.insert(root.join(cstr!("Other{index}.vue")), "unrelated");
        }
        let mut previous = capture(&root, &before);
        let mut paths = vec![root.join("Host.vue"), root.join("Dependency.vue")];
        paths.extend((0..closed).map(|i| root.join(cstr!("Missing{i}.vue"))));
        paths.sort();
        previous.stamps = paths
            .into_iter()
            .map(crate::package_route::stamp::InputStamp::capture)
            .collect();
        previous.compact_overlay_inputs();
        let mut after = before;
        after.insert(root.join("Other0.vue"), "changed unrelated bytes");
        let current = capture(&root, &after);
        assert_ne!(current.overlays, previous.overlays);
        assert!(current.dependency_overlays_match(&previous));
        assert!(previous.dependency_overlays_current(&after));
        for operation in ["match", "current"] {
            let query = || {
                if operation == "match" {
                    black_box(&current).dependency_overlays_match(black_box(&previous))
                } else {
                    black_box(&previous).dependency_overlays_current(black_box(&after))
                }
            };
            for _ in 0..100 {
                assert!(black_box(query()));
            }
            for sample in 0..5 {
                let wall = Instant::now();
                let cpu = cpu_ns();
                let mut correct = 0_usize;
                for _ in 0..1_000 {
                    correct += usize::from(black_box(query()));
                }
                let cpu = cpu_ns() - cpu;
                let wall = wall.elapsed().as_nanos();
                assert_eq!(correct, 1_000);
                println!(
                    "READSET {}",
                    serde_json::json!({"kind":"sample","case":name,"operation":operation,"sample":sample,"iterations":1000,"correct":correct,"cpuNs":cpu,"wallNs":wall.to_string(),"open":after.len(),"stamps":previous.stamps.len()})
                );
            }
        }
    }
}
