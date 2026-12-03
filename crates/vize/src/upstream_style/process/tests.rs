use super::{EvaluationOptions, TransportIssue, run_source};
use std::os::unix::process::{CommandExt, ExitStatusExt};
use std::{
    ffi::OsString,
    process::Command,
    thread,
    time::{Duration, Instant},
};

fn node() -> OsString {
    std::env::var_os("VIZE_UPSTREAM_NODE").unwrap_or_else(|| "node".into())
}
fn options() -> EvaluationOptions {
    EvaluationOptions {
        work_timeout: Duration::from_secs(2),
        max_evidence_bytes_per_stream: 1024 * 1024,
    }
}

#[test]
fn nonzero_invalid_utf8_keeps_both_raw_streams_and_actual_status() {
    let source = "process.stdout.write(Buffer.from([255])); process.stderr.write('complete error'); process.exitCode = 23;";
    let (evidence, failure) = run_source(&node(), b"", &options(), source);
    assert!(failure.is_none());
    assert_eq!(evidence.status().unwrap().code(), Some(23));
    assert_eq!(evidence.stdout(), &[255]);
    assert_eq!(evidence.stderr(), b"complete error");
    assert!(evidence.raw_complete());
    assert!(evidence.group_drained());
    assert!(!evidence.forced_cleanup());
}

#[test]
fn finite_work_deadline_retains_partial_output_and_refuses_forced_cleanup() {
    let source = "process.stdout.write('before deadline'); process.stderr.write('diagnostic'); setInterval(() => {}, 1000);";
    let (evidence, failure) = run_source(&node(), b"", &options(), source);
    assert_eq!(failure.unwrap().issue(), TransportIssue::Deadline);
    assert_eq!(evidence.stdout(), b"before deadline");
    assert_eq!(evidence.stderr(), b"diagnostic");
    assert!(evidence.timed_out());
    assert!(evidence.forced_cleanup());
    assert!(!evidence.raw_complete());
    assert!(!evidence.status().is_some_and(|status| status.success()));
}

#[test]
fn exit_zero_parent_with_inherited_live_writer_never_qualifies() {
    let source = "import { spawn } from 'node:child_process'; process.stdout.write('parent'); const child = spawn(process.execPath, ['--eval', `setTimeout(() => process.stdout.write('late'), 2000)`], { stdio: ['ignore', 1, 2] }); process.stderr.write(String(child.pid)); process.exit(0);";
    let (evidence, failure) = run_source(&node(), b"", &options(), source);
    assert_eq!(failure.unwrap().issue(), TransportIssue::ProcessGroup);
    assert_eq!(evidence.status().unwrap().code(), Some(0));
    assert_eq!(evidence.stdout(), b"parent");
    assert!(evidence.forced_cleanup());
    assert!(!evidence.raw_complete());
    let pid = core::str::from_utf8(evidence.stderr()).unwrap();
    assert!(pid.parse::<u32>().unwrap() > 0);
    let deadline = Instant::now() + Duration::from_secs(1);
    loop {
        let state = Command::new("ps")
            .args(["-o", "stat=", "-p", pid])
            .output()
            .unwrap();
        assert!(matches!(state.status.code(), Some(0 | 1)));
        let state = core::str::from_utf8(&state.stdout).unwrap().trim();
        // An orphan zombie can remain until the host reaps it. It cannot run
        // or retain writable FDs; a live/sleeping writer must never pass.
        if state.is_empty() || state.starts_with('Z') {
            break;
        }
        assert!(
            Instant::now() < deadline,
            "residual writer still executes: {state}"
        );
        thread::sleep(Duration::from_millis(5));
    }
}

#[test]
fn private_response_keeps_provider_stdout_and_stderr_independent() {
    let source = "import { writeFileSync } from 'node:fs'; process.stdout.write('plugin log'); process.stderr.write('warning'); writeFileSync(process.env.VIZE_UPSTREAM_RESPONSE_PATH, Buffer.from([255, 0, 123]));";
    let (evidence, failure) = run_source(&node(), b"", &options(), source);
    assert!(failure.is_none());
    assert!(evidence.status().unwrap().success());
    assert_eq!(evidence.stdout(), b"plugin log");
    assert_eq!(evidence.stderr(), b"warning");
    assert_eq!(evidence.response(), &[255, 0, 123]);
    assert_eq!(evidence.response_bytes(), 3);
    assert!(evidence.raw_complete());
}

#[test]
fn live_writer_during_drain_obeys_capture_bound() {
    let mut selected = options();
    selected.max_evidence_bytes_per_stream = 128;
    let source = "import { spawn } from 'node:child_process'; spawn(process.execPath, ['--eval', `setTimeout(() => { process.stdout.write('x'.repeat(256)); setInterval(() => {}, 1000); }, 30)`], { stdio: ['ignore', 1, 2] }); process.exit(0);";
    let (evidence, failure) = run_source(&node(), b"", &selected, source);
    assert_eq!(failure.unwrap().issue(), TransportIssue::OutputLimit);
    assert_eq!(evidence.status().unwrap().code(), Some(0));
    assert_eq!(evidence.stdout(), &[b'x'; 128]);
    assert_eq!(evidence.stdout_bytes(), 256);
    assert!(evidence.forced_cleanup());
    assert!(!evidence.raw_complete());
}

#[test]
fn selected_group_drain_cannot_extend_the_work_deadline() {
    let mut selected = options();
    selected.work_timeout = Duration::from_millis(400);
    let source = "import { spawn } from 'node:child_process'; spawn(process.execPath, ['--eval', `setInterval(() => {}, 1000)`], { stdio: ['ignore', 1, 2] }); setTimeout(() => process.exit(0), 250);";
    let (evidence, failure) = run_source(&node(), b"", &selected, source);
    assert_eq!(failure.unwrap().issue(), TransportIssue::Deadline);
    assert_eq!(evidence.status().unwrap().code(), Some(0));
    assert!(evidence.timed_out());
    assert!(evidence.forced_cleanup());
    assert!(!evidence.raw_complete());
}

#[test]
fn live_capture_growth_refuses_before_deadline_and_retains_incomplete_prefixes() {
    let mut selected = options();
    selected.max_evidence_bytes_per_stream = 5;
    let (evidence, failure) = run_source(
        &node(),
        b"",
        &selected,
        "process.stdout.write('0123456789'); setInterval(() => {}, 1000);",
    );
    assert_eq!(failure.unwrap().issue(), TransportIssue::OutputLimit);
    assert_eq!(evidence.status().unwrap().signal(), Some(libc::SIGKILL));
    assert_eq!(evidence.stdout(), b"01234");
    assert_eq!(evidence.stdout_bytes(), 10);
    assert!(!evidence.raw_complete());
    assert!(evidence.forced_cleanup());
    assert!(!evidence.timed_out());
}

#[test]
fn completed_exit_zero_oversized_snapshot_refuses_without_forced_cleanup() {
    use std::{
        process::{Command, Stdio},
        thread,
        time::Instant,
    };
    let mut stdout = tempfile::tempfile().unwrap();
    let mut stderr = tempfile::tempfile().unwrap();
    let mut response = tempfile::tempfile().unwrap();
    let mut child = Command::new(node())
        .args([
            "--input-type=module-typescript",
            "--eval",
            "process.stdout.write('0123456789');",
        ])
        .process_group(0)
        .stdin(Stdio::null())
        .stdout(Stdio::from(stdout.try_clone().unwrap()))
        .stderr(Stdio::from(stderr.try_clone().unwrap()))
        .spawn()
        .unwrap();
    let pid = i32::try_from(child.id()).unwrap();
    let deadline = Instant::now() + options().work_timeout;
    let status = loop {
        if let Some(status) = child.try_wait().unwrap() {
            break status;
        }
        if Instant::now() >= deadline {
            let _ = child.kill();
            panic!("completed-output control did not finish within its work bound");
        }
        thread::sleep(Duration::from_millis(5));
    };
    assert_eq!(status.code(), Some(0));
    assert!(!super::group_exists(pid).unwrap());
    let mut evidence = super::empty();
    evidence.status = Some(status);
    evidence.group_drained = true;
    let mut selected = options();
    selected.max_evidence_bytes_per_stream = 5;
    // Drive the production post-snapshot adjudication with actual, already
    // completed file-backed output. The separate live test drives the poller.
    let (evidence, failure) = super::finish_capture(
        evidence,
        None,
        &mut stdout,
        &mut stderr,
        &mut response,
        &selected,
    );
    assert_eq!(failure.unwrap().issue(), TransportIssue::OutputLimit);
    assert_eq!(evidence.status().unwrap().code(), Some(0));
    assert_eq!(evidence.stdout(), b"01234");
    assert_eq!(evidence.stdout_bytes(), 10);
    assert!(evidence.group_drained());
    assert!(!evidence.forced_cleanup());
    assert!(!evidence.timed_out());
    assert!(!evidence.raw_complete());
}

#[test]
fn zero_work_budget_refuses_before_start() {
    let mut selected = options();
    selected.work_timeout = Duration::ZERO;
    let (evidence, failure) = run_source(
        &node(),
        b"",
        &selected,
        "process.stdout.write('must not execute');",
    );
    assert_eq!(failure.unwrap().issue(), TransportIssue::Options);
    assert!(evidence.status().is_none());
    assert!(evidence.stdout().is_empty());
}
