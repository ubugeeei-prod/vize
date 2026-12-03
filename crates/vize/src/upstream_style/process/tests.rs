use super::{EvaluationOptions, TransportIssue, run_source};
use std::os::unix::process::{CommandExt, ExitStatusExt};
use std::{
    ffi::OsString,
    fs::File,
    process::{Command, ExitStatus, Stdio},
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

struct ReadyWriter {
    pid: i32,
    status: ExitStatus,
    gate: tempfile::TempDir,
    stdout: File,
    stderr: File,
    response: File,
}
impl Drop for ReadyWriter {
    fn drop(&mut self) {
        let _ = super::kill_group(self.pid);
    }
}
fn reaped_parent_with_acknowledged_writer() -> ReadyWriter {
    let gate = tempfile::tempdir().unwrap();
    let stdout = tempfile::tempfile().unwrap();
    let stderr = tempfile::tempfile().unwrap();
    let response = tempfile::tempfile().unwrap();
    // The direct parent exits only after its inherited-FD writer has started
    // and acknowledged readiness. No drain assertion depends on Node startup.
    let source = "import { spawn } from 'node:child_process'; const child = spawn(process.execPath, ['--input-type=module', '--eval', `import { existsSync } from 'node:fs'; let wrote = false; setInterval(() => { if (!wrote && existsSync(process.argv[1])) { wrote = true; process.stdout.write('x'.repeat(256)); } }, 5); process.send('ready');`, process.argv[1]], { stdio: ['ignore', 1, 2, 'ipc'] }); child.once('message', () => process.exit(0));";
    let mut child = Command::new(node())
        .args(["--input-type=module", "--eval", source])
        .arg(gate.path().join("write"))
        .process_group(0)
        .stdin(Stdio::null())
        .stdout(Stdio::from(stdout.try_clone().unwrap()))
        .stderr(Stdio::from(stderr.try_clone().unwrap()))
        .spawn()
        .unwrap();
    let pid = i32::try_from(child.id()).unwrap();
    let deadline = Instant::now() + Duration::from_secs(5);
    let status = loop {
        if let Some(status) = child.try_wait().unwrap() {
            break status;
        }
        if Instant::now() >= deadline {
            let _ = super::kill_group(pid);
            let _ = child.wait();
            panic!("writer readiness was not acknowledged before the setup deadline");
        }
        thread::sleep(Duration::from_millis(5));
    };
    let result = ReadyWriter {
        pid,
        status,
        gate,
        stdout,
        stderr,
        response,
    };
    assert_eq!(result.status.code(), Some(0));
    assert!(super::group_exists(result.pid).unwrap());
    result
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
    let mut actual = reaped_parent_with_acknowledged_writer();
    std::fs::write(
        actual.gate.path().join("write"),
        b"begin actual inherited writer",
    )
    .unwrap();
    let setup_deadline = Instant::now() + Duration::from_secs(2);
    while actual.stdout.metadata().unwrap().len() < 256 {
        assert!(
            Instant::now() < setup_deadline,
            "ready inherited writer did not produce its declared bytes"
        );
        thread::sleep(Duration::from_millis(5));
    }
    // Establish actual file growth before starting the bounded drain phase.
    // This tests the live-group growth refusal without a scheduler-speed oracle.
    let failure = super::drain_group(
        actual.pid,
        Instant::now() + Duration::from_secs(2),
        [&actual.stdout, &actual.stderr, &actual.response],
        128,
    )
    .unwrap_err();
    super::kill_group(actual.pid).unwrap();
    assert_eq!(failure.issue(), TransportIssue::OutputLimit);
    let (prefix, total) = super::capture(&mut actual.stdout, 128).unwrap();
    assert_eq!(prefix, &[b'x'; 128]);
    assert_eq!(total, 256);
}

#[test]
fn selected_group_drain_cannot_extend_the_work_deadline() {
    let actual = reaped_parent_with_acknowledged_writer();
    // Adjudicate an already elapsed work deadline only after actual status0
    // and a ready live descendant are established. No sleep-margin oracle.
    let failure = super::drain_group(
        actual.pid,
        Instant::now(),
        [&actual.stdout, &actual.stderr, &actual.response],
        1024,
    )
    .unwrap_err();
    super::kill_group(actual.pid).unwrap();
    assert_eq!(failure.issue(), TransportIssue::Deadline);
}

#[test]
fn live_capture_growth_refuses_before_deadline_and_retains_incomplete_prefixes() {
    let mut selected = options();
    selected.max_evidence_bytes_per_stream = 5;
    for (index, source) in [
        "process.stdout.write('0123456789'); setInterval(() => {}, 1000);",
        "process.stderr.write('0123456789'); setInterval(() => {}, 1000);",
        "import { writeFileSync } from 'node:fs'; writeFileSync(process.env.VIZE_UPSTREAM_RESPONSE_PATH, '0123456789'); setInterval(() => {}, 1000);",
    ].iter().enumerate() {
        let (evidence, failure) = run_source(&node(), b"", &selected, source);
        assert_eq!(failure.unwrap().issue(), TransportIssue::OutputLimit);
        assert_eq!(evidence.status().unwrap().signal(), Some(libc::SIGKILL));
        for (stream, (prefix, total)) in [
            (evidence.stdout(), evidence.stdout_bytes()),
            (evidence.stderr(), evidence.stderr_bytes()),
            (evidence.response(), evidence.response_bytes()),
        ].into_iter().enumerate() {
            if stream == index { assert_eq!(prefix, b"01234"); assert_eq!(total, 10); }
            else { assert!(prefix.is_empty()); assert_eq!(total, 0); }
        }
        assert!(!evidence.raw_complete());
        assert!(evidence.forced_cleanup());
        assert!(!evidence.timed_out());
    }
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
