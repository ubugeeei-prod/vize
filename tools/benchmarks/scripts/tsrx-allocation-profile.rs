//! Allocation-only observer; its instrumented latency is never a timing result.
use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};
use std::{env, fs, hint::black_box, path::Path};
use vize_l4::lang::tsrx::{CompileOptions, Target, compile};

static CALLS: AtomicU64 = AtomicU64::new(0);
static BYTES: AtomicU64 = AtomicU64::new(0);
static LIVE: AtomicU64 = AtomicU64::new(0);
static PEAK: AtomicU64 = AtomicU64::new(0);
struct CountedSystem;
fn allocated(bytes: usize) {
    CALLS.fetch_add(1, Relaxed);
    BYTES.fetch_add(bytes as u64, Relaxed);
    let live = LIVE.fetch_add(bytes as u64, Relaxed) + bytes as u64;
    PEAK.fetch_max(live, Relaxed);
}
// SAFETY: Forward the unchanged pointer/layout to System. Counters never allocate.
unsafe impl GlobalAlloc for CountedSystem {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        // SAFETY: The caller supplies the allocation contract unchanged.
        let ptr = unsafe { System.alloc(layout) };
        if !ptr.is_null() {
            allocated(layout.size());
        }
        ptr
    }
    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        // SAFETY: The caller supplies the allocation contract unchanged.
        let ptr = unsafe { System.alloc_zeroed(layout) };
        if !ptr.is_null() {
            allocated(layout.size());
        }
        ptr
    }
    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        LIVE.fetch_sub(layout.size() as u64, Relaxed);
        // SAFETY: Forward the original allocation's pointer/layout unchanged.
        unsafe { System.dealloc(ptr, layout) };
    }
    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        // SAFETY: Forward the caller's original layout and new size unchanged.
        let next = unsafe { System.realloc(ptr, layout, size) };
        if !next.is_null() {
            LIVE.fetch_sub(layout.size() as u64, Relaxed);
            allocated(size);
        }
        next
    }
}
#[global_allocator]
static ALLOCATOR: CountedSystem = CountedSystem;

fn observe<T>(run: impl FnOnce() -> T) -> (T, serde_json::Value) {
    let live = LIVE.load(Relaxed);
    PEAK.store(live, Relaxed);
    let calls = CALLS.load(Relaxed);
    let bytes = BYTES.load(Relaxed);
    let value = run();
    // Snapshot before constructing JSON; retained return-value/drop are outside.
    let count = CALLS.load(Relaxed) - calls;
    let requested = BYTES.load(Relaxed) - bytes;
    let peak = PEAK.load(Relaxed).saturating_sub(live);
    let retained = LIVE.load(Relaxed).saturating_sub(live);
    (
        value,
        serde_json::json!({ "calls": count, "requested_bytes": requested,
        "peak_bytes_over_start": peak, "retained_bytes_over_start": retained }),
    )
}

fn main() {
    let args: Vec<_> = env::args().collect();
    let root = Path::new(&args[1]);
    let lane = args[2].as_str();
    assert!(matches!(
        lane,
        "all" | "empty" | "no-props" | "unused-props"
    ));
    let files: Vec<_> = if matches!(lane, "no-props" | "unused-props") {
        vec![root.parent().unwrap().join("syntax-empty-container.tsrx")]
    } else {
        fs::read_dir(root)
            .unwrap()
            .map(Result::unwrap)
            .map(|entry| entry.path())
            .collect()
    };
    let mut inputs: Vec<_> = files
        .into_iter()
        .filter(|file| {
            file.extension()
                .is_some_and(|extension| extension == "tsrx")
        })
        .filter(|file| {
            lane == "all"
                || matches!(lane, "no-props" | "unused-props")
                || file.file_stem().unwrap() == "empty"
        })
        .map(|file| {
            let name = file.file_stem().unwrap().to_str().unwrap().to_owned();
            let mut source = fs::read_to_string(file).unwrap();
            if lane == "unused-props" {
                assert_eq!(source.matches("A()").count(), 1);
                source = source.replacen("A()", "A(props)", 1);
            }
            (name, source)
        })
        .collect();
    inputs.sort();
    assert_eq!(inputs.len(), if lane == "all" { 18 } else { 1 });
    let output = |name: &str, source: &str| {
        compile(
            black_box(source),
            &CompileOptions {
                filename: name,
                target: Target::Dom,
                source_map: false,
                erase_types: false,
            },
        )
        .unwrap_or_else(|failure| panic!("{name}: {:?}", failure.diagnostics))
        .code
    };
    for _ in 0..100 {
        for (name, source) in &inputs {
            black_box(output(name, source));
        }
    }
    let (probe, control) = observe(|| black_box(Vec::<u8>::with_capacity(128)));
    assert_eq!(probe.capacity(), 128);
    assert_eq!(control["calls"], 1);
    assert_eq!(control["requested_bytes"], 128);
    assert_eq!(control["retained_bytes_over_start"], 128);
    drop(probe);
    let rows: Vec<_> = inputs
        .iter()
        .map(|(name, source)| {
            let mut samples = Vec::new();
            let mut code = None;
            for _ in 0..3 {
                let (result, sample) = observe(|| output(name, source));
                if let Some(prior) = &code {
                    assert_eq!(prior, &result);
                }
                code = Some(result);
                samples.push(sample);
            }
            serde_json::json!({ "name": name, "code": code.unwrap().as_str(), "samples": samples })
        })
        .collect();
    println!(
        "{}",
        serde_json::json!({ "control": control, "lane": lane, "rows": rows,
        "scope": "compile return; retained code drop and all JSON construction outside window",
        "allocator": "CountedSystem: allocation-like calls include successful realloc; no timing claim" })
    );
}
