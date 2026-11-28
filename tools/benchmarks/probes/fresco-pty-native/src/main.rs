//! Frozen supplemental real-PTY client; no instruction markers are changed.
#[cfg(not(all(target_os = "linux", target_arch = "x86_64")))]
compile_error!("native PTY qualification uses the existing Linux x86_64 lane");

use davinci_harness::alloc::{self, CountingAllocator};
use std::{hint::black_box, io::Write, mem::MaybeUninit, sync::atomic::Ordering, time::Instant};
use vize_fresco::terminal::{
    Backend, CursorShape, TerminalMode, TerminalOptions, TerminalSignalHookInstallation,
    install_terminal_signal_hook,
};

#[global_allocator]
static ALLOCATOR: CountingAllocator = CountingAllocator::mimalloc();
const BATCH: usize = 16_384;
mod signals;
use signals::{
    CALLBACK_ERRORS, ENTRY_ERRNO, ENTRY_MASK, INFORMATION, OBSERVED_ERRNO, OBSERVED_SIGNAL,
    SIGINFO, SIMPLE, action, assert_attributes, attributes, blocked_usr1, mask, siginfo, simple,
};
fn marker(bytes: &[u8]) {
    let mut out = std::io::stdout();
    out.write_all(bytes).unwrap();
    out.flush().unwrap();
}
fn clock_resolution(clock: libc::clockid_t) -> u64 {
    let mut value = MaybeUninit::<libc::timespec>::zeroed();
    // SAFETY: these valid native clocks write a live local resolution output.
    assert_eq!(unsafe { libc::clock_getres(clock, value.as_mut_ptr()) }, 0);
    // SAFETY: successful clock_getres initialized the output.
    let value = unsafe { value.assume_init() };
    u64::try_from(value.tv_sec).unwrap() * 1_000_000_000 + u64::try_from(value.tv_nsec).unwrap()
}
fn cpu_ns() -> u64 {
    let mut time = MaybeUninit::<libc::timespec>::zeroed();
    // SAFETY: a valid process CPU clock writes one live timespec output.
    assert_eq!(
        unsafe { libc::clock_gettime(libc::CLOCK_PROCESS_CPUTIME_ID, time.as_mut_ptr()) },
        0
    );
    // SAFETY: the successful call initialized time.
    let time = unsafe { time.assume_init() };
    u64::try_from(time.tv_sec).unwrap() * 1_000_000_000 + u64::try_from(time.tv_nsec).unwrap()
}
fn window<T>(name: &str, operations: usize, run: impl FnOnce() -> T) -> T {
    let before = alloc::stats();
    let cpu = cpu_ns();
    let started = Instant::now();
    let (value, heap) = alloc::measure_returning(run);
    let wall_ns = u64::try_from(started.elapsed().as_nanos()).unwrap();
    let cpu_ns = cpu_ns() - cpu;
    let after = alloc::stats();
    let heap = heap.expect("the counting mimalloc allocator is installed");
    eprintln!(
        "FRESCO_PTY_PHASE {}",
        serde_json::json!({
            "name": name, "operations": operations, "wall_ns": wall_ns, "cpu_ns": cpu_ns,
            "allocation_calls": heap.calls, "peak_bytes_over_start": heap.peak_bytes_over_start,
            "live_before": before.live_bytes, "live_after": after.live_bytes,
        })
    );
    value
}
fn backend(raw: &libc::termios) -> Backend<std::io::Stdout> {
    let mut backend = Backend::new().unwrap();
    assert_eq!((backend.width(), backend.height()), (80, 24));
    backend
        .init_with_options(TerminalOptions {
            raw_mode: true,
            alternate_screen: true,
            mouse_capture: true,
            bracketed_paste: true,
            hide_cursor: true,
        })
        .unwrap();
    backend.cursor_mut().set_shape(CursorShape::Bar);
    backend.cursor_mut().set_blinking(false);
    backend.flush().unwrap();
    assert_attributes(raw);
    for mode in [
        TerminalMode::RawMode,
        TerminalMode::AlternateScreen,
        TerminalMode::MouseCapture,
        TerminalMode::BracketedPaste,
        TerminalMode::CursorShape,
        TerminalMode::CursorVisibility,
    ] {
        assert!(backend.session_state().owns(mode));
    }
    backend
}
fn delivered(scenario: &str, iteration: usize) {
    let (signal, exit_errno) = match scenario {
        "simple" => (libc::SIGTERM, libc::EDOM),
        "siginfo" => (libc::SIGINT, libc::ERANGE),
        "ignore" => (libc::SIGQUIT, ENTRY_ERRNO),
        _ => panic!("unexpected delivery scenario"),
    };
    assert_eq!(
        blocked_usr1(),
        0,
        "SIGUSR1 must be unblocked outside delivery"
    );
    INFORMATION.store(0, Ordering::Relaxed);
    ENTRY_MASK.store(0, Ordering::Relaxed);
    mask(
        signal,
        if scenario == "simple" {
            libc::SA_RESTART
        } else {
            0
        },
    );
    marker(b"[FRESCO_SIGNAL_BEGIN]");
    errno::set_errno(errno::Errno(ENTRY_ERRNO));
    // SAFETY: the public hook installed the selected valid C handler ABI.
    assert_eq!(unsafe { libc::raise(signal) }, 0);
    assert_eq!(errno::errno().0, exit_errno);
    marker(b"[FRESCO_SIGNAL_END]");
    assert_eq!(
        blocked_usr1(),
        0,
        "delivery restores the original thread mask"
    );
    let expected_simple = if scenario == "simple" {
        iteration + 1
    } else {
        0
    };
    let expected_siginfo = if scenario == "siginfo" {
        iteration + 1
    } else {
        0
    };
    assert_eq!(SIMPLE.load(Ordering::Relaxed), expected_simple);
    assert_eq!(SIGINFO.load(Ordering::Relaxed), expected_siginfo);
    if scenario != "ignore" {
        assert_eq!(OBSERVED_SIGNAL.load(Ordering::Relaxed), signal);
        assert_eq!(OBSERVED_ERRNO.load(Ordering::Relaxed), ENTRY_ERRNO);
        assert_eq!(ENTRY_MASK.load(Ordering::Relaxed), 1);
    }
    assert_eq!(CALLBACK_ERRORS.load(Ordering::Relaxed), 0);
    if scenario == "siginfo" {
        assert_eq!(INFORMATION.load(Ordering::Relaxed), 1);
    }
}
fn main() {
    let total = Instant::now();
    let scenario = std::env::args().nth(1).expect("scenario is required");
    assert!(matches!(
        scenario.as_str(),
        "restore" | "close" | "simple" | "siginfo" | "ignore" | "default"
    ));
    alloc::mark_installed();
    eprintln!(
        "FRESCO_PTY_CLOCKS {}",
        serde_json::json!({
            "native_pid": std::process::id(),
        "monotonic_resolution_ns": clock_resolution(libc::CLOCK_MONOTONIC),
            "process_cpu_resolution_ns": clock_resolution(libc::CLOCK_PROCESS_CPUTIME_ID),
        })
    );
    window("timer_control", 0, || ());
    assert_eq!(
        blocked_usr1(),
        0,
        "fresh process starts with SIGUSR1 unblocked"
    );
    let (original, raw) = window("setup", 1, || {
        // Match the established allocator-only preinitialization, before any product call.
        let reserved = Vec::<u8>::with_capacity(64 * 1024 * 1024);
        assert_eq!(reserved.capacity(), 64 * 1024 * 1024);
        drop(black_box(reserved));
        action(
            libc::SIGTERM,
            simple as *const () as usize,
            libc::SA_RESTART,
        );
        action(
            libc::SIGINT,
            siginfo as *const () as usize,
            libc::SA_SIGINFO,
        );
        action(libc::SIGQUIT, libc::SIG_IGN, 0);
        action(libc::SIGHUP, libc::SIG_DFL, 0);
        let original = attributes();
        let mut raw = original;
        // SAFETY: cfmakeraw transforms one initialized local termios value.
        unsafe { libc::cfmakeraw(&mut raw) };
        (original, raw)
    });
    let installed = window("first_hook_install", 1, install_terminal_signal_hook).unwrap();
    assert!(matches!(
        installed,
        TerminalSignalHookInstallation::Installed
    ));
    window("already_installed_calls", BATCH, || {
        for _ in 0..BATCH {
            assert!(matches!(
                install_terminal_signal_hook().unwrap(),
                TerminalSignalHookInstallation::AlreadyInstalled
            ));
        }
    });
    mask(libc::SIGTERM, libc::SA_RESTART);
    mask(libc::SIGINT, libc::SA_SIGINFO);
    mask(libc::SIGQUIT, 0);
    mask(libc::SIGHUP, 0);
    if scenario == "default" {
        let active = window("active_default_setup", 1, || backend(&raw));
        std::mem::forget(active);
        eprintln!("FRESCO_PTY_DEFAULT_READY");
        marker(b"[FRESCO_SIGNAL_BEGIN]");
        // SAFETY: the real hook must restore the PTY and re-raise native SIGHUP.
        unsafe { libc::raise(libc::SIGHUP) };
        std::process::exit(102);
    }
    window("active_lifecycle_batch", BATCH, || {
        for iteration in 0..BATCH {
            let mut active = backend(&raw);
            if matches!(scenario.as_str(), "simple" | "siginfo" | "ignore") {
                delivered(&scenario, iteration);
                assert_attributes(&original);
            }
            marker(b"[FRESCO_CLOSE_BEGIN]");
            if scenario == "close" {
                drop(active);
            } else {
                active.restore().unwrap();
                assert!(active.session_state().is_inactive());
                drop(active);
            }
            assert_attributes(&original);
            marker(b"[FRESCO_CLOSE_END]");
        }
    });
    window("teardown", 1, || {
        assert_attributes(&original);
        mask(libc::SIGTERM, libc::SA_RESTART);
        mask(libc::SIGINT, libc::SA_SIGINFO);
        mask(libc::SIGQUIT, 0);
        mask(libc::SIGHUP, 0);
    });
    eprintln!(
        "FRESCO_PTY_ORACLE {}",
        serde_json::json!({
            "scenario": scenario, "operations": BATCH, "width": 80, "height": 24,
            "simple_calls": SIMPLE.load(Ordering::Relaxed), "siginfo_calls": SIGINFO.load(Ordering::Relaxed),
            "information": INFORMATION.load(Ordering::Relaxed), "observed_signal": OBSERVED_SIGNAL.load(Ordering::Relaxed),
            "entry_errno": OBSERVED_ERRNO.load(Ordering::Relaxed), "inherited_mask": true, "entry_mask": ENTRY_MASK.load(Ordering::Relaxed),
        "callback_errors": CALLBACK_ERRORS.load(Ordering::Relaxed), "errors": 0,
            "total_client_wall_ns": u64::try_from(total.elapsed().as_nanos()).unwrap(),
        })
    );
}
