use super::{EvaluationOptions, TransportIssue, run_source};
use std::{ffi::OsString, time::Duration};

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
    let source = "import { spawn } from 'node:child_process'; process.stdout.write('parent'); spawn(process.execPath, ['--eval', `setTimeout(() => process.stdout.write('late'), 2000)`], { stdio: ['ignore', 1, 2] }); process.exit(0);";
    let (evidence, failure) = run_source(&node(), b"", &options(), source);
    assert_eq!(failure.unwrap().issue(), TransportIssue::ProcessGroup);
    assert_eq!(evidence.status().unwrap().code(), Some(0));
    assert_eq!(evidence.stdout(), b"parent");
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
    use std::os::unix::process::ExitStatusExt;
    assert_eq!(evidence.status().unwrap().signal(), Some(libc::SIGKILL));
    assert_eq!(evidence.stdout(), b"01234");
    assert_eq!(evidence.stdout_bytes(), 10);
    assert!(!evidence.raw_complete());
    assert!(evidence.forced_cleanup());
    assert!(!evidence.timed_out());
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
