//! Standalone consumer of the actual foundation crate, used by the paired driver.
use std::{error::Error, hint::black_box, time::Instant};
use vize_shared_lib::general::{camelize, capitalize, hyphenate, to_handler_key};

#[cfg(feature = "allocation-probe")]
#[global_allocator]
static ALLOCATOR: vize_shared_lib::profiler::ProfilingAllocator<std::alloc::System> =
    vize_shared_lib::profiler::ProfilingAllocator::from_allocator(std::alloc::System);

fn inputs(shape: &str) -> Result<Vec<String>, Box<dyn Error>> {
    let names = match shape {
        "plain" => [
            "click",
            "modelValue",
            "onUpdate",
            "componentName",
            "data",
            "_prop",
        ]
        .map(String::from)
        .to_vec(),
        "delimited" => [
            "foo-bar",
            "model-value",
            "on-update-value",
            "--a-_1",
            "a--b",
            "-foo-",
        ]
        .map(String::from)
        .to_vec(),
        "unicode" => [
            "雪-data-café",
            "😀-x",
            "éclair",
            "雪-😀",
            "Événement-name",
            "a-\u{301}",
        ]
        .map(String::from)
        .to_vec(),
        "long" => [
            "componentName".repeat(48),
            "component-event-name-".repeat(32),
            "雪😀".repeat(96),
            "--a-_1-".repeat(64),
        ]
        .to_vec(),
        _ => return Err("unknown shape".into()),
    };
    Ok(names)
}

fn hex(bytes: &[u8]) -> String {
    use std::fmt::Write as _;
    let mut result = String::new();
    for byte in bytes {
        let _ = write!(result, "{byte:02x}");
    }
    result
}

fn run(function: fn(&str) -> vize_shared_lib::String, names: &[String], rounds: usize) -> usize {
    let mut checksum = 0usize;
    for _ in 0..rounds {
        for name in names {
            let output = black_box(function(black_box(name)));
            checksum = checksum.wrapping_add(output.len());
        }
    }
    black_box(checksum)
}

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
    // SAFETY: this Linux-only carrier passes a live, aligned timespec to the
    // POSIX function. Linux CLOCK_PROCESS_CPUTIME_ID is 2; c_long matches its ABI.
    let status = unsafe { clock_gettime(2, &raw mut time) };
    if status != 0 || time.seconds < 0 || !(0..1_000_000_000).contains(&time.nanoseconds) {
        return Err("process CPU clock unavailable".into());
    }
    Ok(time.seconds as u128 * 1_000_000_000 + time.nanoseconds as u128)
}

fn main() -> Result<(), Box<dyn Error>> {
    let mut arguments = std::env::args().skip(1);
    let operation = arguments.next().ok_or("operation required")?;
    let shape = arguments.next().ok_or("shape required")?;
    let rounds: usize = arguments.next().ok_or("rounds required")?.parse()?;
    let function = match operation.as_str() {
        "camelize" => camelize,
        "capitalize" => capitalize,
        "handler" => to_handler_key,
        "hyphenate" => hyphenate,
        _ => return Err("unknown operation".into()),
    };
    let names = inputs(&shape)?;
    let packet = names
        .iter()
        .map(|name| {
            format!(
                "{}:{}",
                hex(name.as_bytes()),
                hex(function(name).as_bytes())
            )
        })
        .collect::<Vec<_>>()
        .join("|");
    let _ = run(function, &names, 1000);

    #[cfg(feature = "allocation-probe")]
    {
        vize_shared_lib::profiler::reset_allocation_counters();
        vize_shared_lib::profiler::set_allocation_tracking_enabled(true);
    }
    let cpu_start = process_cpu_ns()?;
    let start = Instant::now();
    let checksum = run(function, &names, rounds);
    let ns = start.elapsed().as_nanos();
    let cpu_ns = process_cpu_ns()?
        .checked_sub(cpu_start)
        .ok_or("CPU clock regressed")?;
    #[cfg(feature = "allocation-probe")]
    vize_shared_lib::profiler::set_allocation_tracking_enabled(false);

    let allocation = if cfg!(feature = "allocation-probe") {
        let snapshot = vize_shared_lib::profiler::allocation_snapshot();
        format!(
            "{{\"calls\":{},\"requestedBytes\":{},\"releasedBytes\":{}}}",
            snapshot.allocation_calls(),
            snapshot.requested_bytes(),
            snapshot.released_bytes()
        )
    } else {
        "null".into()
    };
    println!(
        "{{\"operation\":\"{operation}\",\"shape\":\"{shape}\",\"rounds\":{rounds},\"calls\":{},\"ns\":{ns},\"cpuNs\":{cpu_ns},\"checksum\":{checksum},\"packet\":\"{packet}\",\"allocation\":{allocation}}}",
        names.len() * rounds
    );
    Ok(())
}
