//! Linux consumer: fresh-process first call, warmed calls, separate allocator observer.
use std::{error::Error, hint::black_box, time::Instant};
use vize_compiler_sfc::style::apply_scoped_css;

#[cfg(not(feature = "allocation-probe"))]
#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;
#[cfg(feature = "allocation-probe")]
#[global_allocator]
static ALLOCATOR: vize_shared_lib::profiler::ProfilingAllocator<mimalloc::MiMalloc> =
    vize_shared_lib::profiler::ProfilingAllocator::from_allocator(mimalloc::MiMalloc);

#[repr(C)]
struct ClockTime {
    seconds: core::ffi::c_long,
    nanoseconds: core::ffi::c_long,
}
unsafe extern "C" {
    fn clock_gettime(clock: core::ffi::c_int, time: *mut ClockTime) -> core::ffi::c_int;
}
fn process_cpu_ns() -> Result<u128, Box<dyn Error>> {
    let mut time = ClockTime {
        seconds: 0,
        nanoseconds: 0,
    };
    // SAFETY: this Linux-only carrier supplies a live aligned timespec with
    // Linux's c_long ABI. CLOCK_PROCESS_CPUTIME_ID is 2; the return is checked.
    let status = unsafe { clock_gettime(2, &raw mut time) };
    if status != 0 || time.seconds < 0 || !(0..1_000_000_000).contains(&time.nanoseconds) {
        return Err("process CPU clock unavailable".into());
    }
    Ok(time.seconds as u128 * 1_000_000_000 + time.nanoseconds as u128)
}
fn input(shape: &str) -> Result<String, Box<dyn Error>> {
    Ok(match shape {
        "plain" => ".profile-button{color:red}".into(),
        "unicode" => ".雪😀::before{content:'café';color:red}".into(),
        "media" => "@media(min-width:20px){.button{color:red}}".into(),
        "keyframes" => "@keyframes pulse{from{opacity:0}to{opacity:1}}.button{animation:pulse 1s;animation-name:pulse}".into(),
        "vendor" => "@-WEBKIT-KEYFRAMES bounce{from{top:0}to{top:2px}}.button{-webkit-animation:bounce 1s}".into(),
        "quoted" => "/* @keyframes fake{} */.x{content:'@keyframes quote{}';animation-name:none}".into(),
        "large" => (0..128).map(|n| format!(".button-{n}:hover{{color:red;padding:2px}}\n")).collect(),
        _ => return Err("unknown shape".into()),
    })
}
fn hex(bytes: &[u8]) -> String {
    use std::fmt::Write as _;
    let mut result = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        let _ = write!(result, "{byte:02x}");
    }
    result
}
fn tracking(enabled: bool) {
    #[cfg(feature = "allocation-probe")]
    {
        if enabled {
            vize_shared_lib::profiler::reset_allocation_counters();
        }
        vize_shared_lib::profiler::set_allocation_tracking_enabled(enabled);
    }
    #[cfg(not(feature = "allocation-probe"))]
    let _ = enabled;
}
fn allocation() -> String {
    #[cfg(feature = "allocation-probe")]
    {
        let snapshot = vize_shared_lib::profiler::allocation_snapshot();
        format!(
            "{{\"calls\":{},\"requestedBytes\":{},\"releasedBytes\":{}}}",
            snapshot.allocation_calls(),
            snapshot.requested_bytes(),
            snapshot.released_bytes()
        )
    }
    #[cfg(not(feature = "allocation-probe"))]
    {
        "null".into()
    }
}
fn main() -> Result<(), Box<dyn Error>> {
    let mut args = std::env::args().skip(1);
    let shape = args.next().ok_or("shape required")?;
    let rounds: usize = args.next().ok_or("rounds required")?.parse()?;
    if rounds == 0 {
        return Err("positive rounds required".into());
    }
    let css = input(&shape)?;
    // No style call or semantic oracle may precede this first-call interval.
    tracking(true);
    let cpu_start = process_cpu_ns()?;
    let start = Instant::now();
    let cold = black_box(apply_scoped_css(
        black_box(&css),
        black_box("data-v-census"),
    ));
    let cold_ns = start.elapsed().as_nanos();
    let cold_cpu_ns = process_cpu_ns()?
        .checked_sub(cpu_start)
        .ok_or("CPU clock regressed")?;
    tracking(false);
    let cold_allocation = allocation();
    let capacity = cold.capacity();
    let packet = hex(cold.as_bytes());
    drop(cold);
    for _ in 0..128 {
        black_box(apply_scoped_css(black_box(&css), "data-v-census"));
    }
    tracking(true);
    let cpu_start = process_cpu_ns()?;
    let start = Instant::now();
    let mut checksum = 0usize;
    for _ in 0..rounds {
        let output = black_box(apply_scoped_css(
            black_box(&css),
            black_box("data-v-census"),
        ));
        checksum = checksum.wrapping_add(output.len());
        drop(output);
    }
    let warm_ns = start.elapsed().as_nanos();
    let warm_cpu_ns = process_cpu_ns()?
        .checked_sub(cpu_start)
        .ok_or("CPU clock regressed")?;
    tracking(false);
    let warm_allocation = allocation();
    let warm = apply_scoped_css(&css, "data-v-census");
    assert_eq!(packet, hex(warm.as_bytes()));
    assert_eq!(capacity, warm.capacity());
    println!(
        "{{\"shape\":\"{shape}\",\"rounds\":{rounds},\"inputBytes\":{},\"inputPacket\":\"{}\",\"packet\":\"{packet}\",\"returnedCapacity\":{capacity},\"checksum\":{checksum},\"coldNs\":{cold_ns},\"coldCpuNs\":{cold_cpu_ns},\"warmNs\":{warm_ns},\"warmCpuNs\":{warm_cpu_ns},\"coldAllocation\":{cold_allocation},\"warmAllocation\":{warm_allocation}}}",
        css.len(),
        hex(css.as_bytes())
    );
    Ok(())
}
