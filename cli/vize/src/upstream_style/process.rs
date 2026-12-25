//! File-backed, finite transport. Forced cleanup always refuses qualification.
use super::{EvaluationOptions, ProcessEvidence, TransportFailure, TransportIssue};
use std::ffi::OsStr;
#[cfg(unix)]
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom, Write},
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};
use vize_shared_lib::ToCompactString;

#[cfg(unix)]
mod reaper;

pub(super) fn empty() -> ProcessEvidence {
    ProcessEvidence {
        status: None,
        stdout: Vec::new(),
        stderr: Vec::new(),
        response: Vec::new(),
        timed_out: false,
        group_drained: false,
        forced_cleanup: false,
        raw_complete: false,
        stdout_bytes: 0,
        stderr_bytes: 0,
        response_bytes: 0,
    }
}
fn issue(kind: TransportIssue, message: impl std::fmt::Display) -> TransportFailure {
    TransportFailure {
        issue: kind,
        message: message.to_compact_string(),
    }
}
#[cfg(unix)]
fn capture(file: &mut File, limit: u64) -> std::io::Result<(Vec<u8>, u64)> {
    let total = file.metadata()?.len();
    file.seek(SeekFrom::Start(0))?;
    let mut bytes = Vec::new();
    // A failed/unknown group may still write. Read only this finite snapshot.
    file.take(total.min(limit)).read_to_end(&mut bytes)?;
    Ok((bytes, total))
}

#[cfg(unix)]
fn group_exists(pid: i32) -> std::io::Result<bool> {
    // SAFETY: kill takes integer IDs only; pid is the positive ID of our child.
    // Signal zero observes the explicitly created child group without changing it.
    let result = unsafe { libc::kill(-pid, 0) };
    if result == 0 {
        return Ok(true);
    }
    let error = std::io::Error::last_os_error();
    if error.raw_os_error() == Some(libc::ESRCH) {
        Ok(false)
    } else {
        Err(error)
    }
}

#[cfg(unix)]
fn check_growth(files: [&File; 3], limit: u64) -> Result<(), TransportFailure> {
    for file in files {
        let bytes = file
            .metadata()
            .map_err(|error| issue(TransportIssue::Capture, error))?
            .len();
        if bytes > limit {
            return Err(issue(
                TransportIssue::OutputLimit,
                "live raw output exceeded the caller's capture bound",
            ));
        }
    }
    Ok(())
}

#[cfg(unix)]
fn drain_group(
    pid: i32,
    deadline: Instant,
    files: [&File; 3],
    limit: u64,
) -> Result<(), TransportFailure> {
    let drain_deadline = deadline.min(Instant::now() + Duration::from_millis(250));
    loop {
        if Instant::now() >= deadline {
            return Err(issue(
                TransportIssue::Deadline,
                "upstream work deadline expired while draining the selected group",
            ));
        }
        match group_exists(pid) {
            Ok(false) => {
                if Instant::now() >= deadline {
                    return Err(issue(
                        TransportIssue::Deadline,
                        "upstream work deadline expired at selected-group closure observation",
                    ));
                }
                return Ok(());
            }
            Ok(true) => {}
            Err(error) => return Err(issue(TransportIssue::ProcessGroup, error)),
        }
        check_growth(files, limit)?;
        if Instant::now() >= drain_deadline {
            return Err(issue(
                TransportIssue::ProcessGroup,
                "live group after direct child completion",
            ));
        }
        thread::sleep(Duration::from_millis(5));
    }
}

#[cfg(unix)]
fn kill_group(pid: i32) -> std::io::Result<()> {
    // SAFETY: kill takes integer IDs only; this is our explicit child group.
    let killed = unsafe { libc::kill(-pid, libc::SIGKILL) };
    if killed == 0 {
        return Ok(());
    }
    let error = std::io::Error::last_os_error();
    if error.raw_os_error() == Some(libc::ESRCH) {
        Ok(())
    } else {
        Err(error)
    }
}

#[cfg(unix)]
fn expired_before_start(deadline: Instant) -> Option<ProcessEvidence> {
    (Instant::now() >= deadline).then(|| {
        let mut evidence = empty();
        evidence.timed_out = true;
        evidence
    })
}

#[cfg(unix)]
pub(super) fn run(
    node: &OsStr,
    input: &[u8],
    options: &EvaluationOptions,
) -> (ProcessEvidence, Option<TransportFailure>) {
    run_source(node, input, options, include_str!("provider.ts"))
}

#[cfg(unix)]
fn run_source(
    node: &OsStr,
    input: &[u8],
    options: &EvaluationOptions,
    source: &str,
) -> (ProcessEvidence, Option<TransportFailure>) {
    use std::os::unix::process::CommandExt;
    if options.work_timeout.is_zero() || options.max_evidence_bytes_per_stream == 0 {
        return (
            empty(),
            Some(issue(
                TransportIssue::Options,
                "finite nonzero work/capture bounds required",
            )),
        );
    }
    let Some(deadline) = Instant::now().checked_add(options.work_timeout) else {
        return (
            empty(),
            Some(issue(
                TransportIssue::Options,
                "work deadline is not representable",
            )),
        );
    };
    let files = (|| {
        let mut stdin = tempfile::tempfile()?;
        stdin.write_all(input)?;
        stdin.seek(SeekFrom::Start(0))?;
        let stdout = tempfile::tempfile()?;
        let stderr = tempfile::tempfile()?;
        let response = tempfile::NamedTempFile::new()?;
        let output = stdout.try_clone()?;
        let error = stderr.try_clone()?;
        Ok::<_, std::io::Error>((stdin, stdout, stderr, response, output, error))
    })();
    let (stdin, mut stdout, mut stderr, mut response, output, error) = match files {
        Ok(files) => files,
        Err(error) => return (empty(), Some(issue(TransportIssue::Capture, error))),
    };
    // Establish a process-owned waiter before creating any child. A child that
    // outlives bounded synchronous cleanup must never lose its wait owner.
    if let Err(error) = reaper::ensure() {
        return (empty(), Some(issue(TransportIssue::Start, error)));
    }
    if let Some(evidence) = expired_before_start(deadline) {
        return (
            evidence,
            Some(issue(
                TransportIssue::Deadline,
                "work deadline expired before starting Node",
            )),
        );
    }
    let mut child = match Command::new(node)
        .args(["--input-type=module-typescript", "--eval", source])
        .env("VIZE_UPSTREAM_RESPONSE_PATH", response.path())
        .process_group(0)
        .stdin(Stdio::from(stdin))
        .stdout(Stdio::from(output))
        .stderr(Stdio::from(error))
        .spawn()
    {
        Ok(child) => child,
        Err(error) => return (empty(), Some(issue(TransportIssue::Start, error))),
    };
    let Ok(pid) = i32::try_from(child.id()) else {
        let _ = child.kill();
        let mut evidence = empty();
        evidence.forced_cleanup = true;
        evidence.status = child.try_wait().ok().flatten();
        if evidence.status.is_none() {
            reaper::submit(child);
        }
        if let Ok((bytes, total)) = capture(&mut stdout, options.max_evidence_bytes_per_stream) {
            evidence.stdout = bytes;
            evidence.stdout_bytes = total;
        }
        if let Ok((bytes, total)) = capture(&mut stderr, options.max_evidence_bytes_per_stream) {
            evidence.stderr = bytes;
            evidence.stderr_bytes = total;
        }
        if let Ok((bytes, total)) = capture(
            response.as_file_mut(),
            options.max_evidence_bytes_per_stream,
        ) {
            evidence.response = bytes;
            evidence.response_bytes = total;
        }
        return (
            evidence,
            Some(issue(
                TransportIssue::ProcessGroup,
                "child PID is not representable",
            )),
        );
    };
    let mut evidence = empty();
    let mut failure = None;
    loop {
        if Instant::now() >= deadline {
            evidence.timed_out = true;
            failure = Some(issue(
                TransportIssue::Deadline,
                "upstream work deadline expired",
            ));
            break;
        }
        match child.try_wait() {
            Ok(Some(status)) => {
                evidence.status = Some(status);
                break;
            }
            Ok(None) => {}
            Err(error) => {
                failure = Some(issue(TransportIssue::Wait, error));
                break;
            }
        }
        // Check actual live file growth, not only the retained snapshot after
        // exit. The group is refused on an observed excess in either stream.
        // The polling interval permits overshoot; this is not a disk quota.
        if let Err(error) = check_growth(
            [&stdout, &stderr, response.as_file()],
            options.max_evidence_bytes_per_stream,
        ) {
            failure = Some(error);
            break;
        }
        thread::sleep(Duration::from_millis(5));
    }
    if evidence.status.is_some() && failure.is_none() {
        match drain_group(
            pid,
            deadline,
            [&stdout, &stderr, response.as_file()],
            options.max_evidence_bytes_per_stream,
        ) {
            Ok(()) => evidence.group_drained = true,
            Err(error) => {
                evidence.timed_out = error.issue() == TransportIssue::Deadline;
                failure = Some(error);
            }
        }
    }
    if !evidence.group_drained {
        evidence.forced_cleanup = true;
        // Forced cleanup is failure even if the selected group subsequently drains.
        if let Err(error) = kill_group(pid)
            && failure.is_none()
        {
            failure = Some(issue(TransportIssue::ProcessGroup, error));
        }
        let cleanup_deadline = Instant::now() + Duration::from_secs(1);
        while Instant::now() < cleanup_deadline {
            if evidence.status.is_none() {
                match child.try_wait() {
                    Ok(Some(status)) => evidence.status = Some(status),
                    Ok(None) => {}
                    Err(error) => {
                        if failure.is_none() {
                            failure = Some(issue(TransportIssue::Wait, error));
                        }
                    }
                }
            }
            if evidence.status.is_some() && matches!(group_exists(pid), Ok(false)) {
                evidence.group_drained = true;
                break;
            }
            thread::sleep(Duration::from_millis(5));
        }
        if failure.is_none() {
            failure = Some(issue(
                TransportIssue::ProcessGroup,
                "forced cleanup cannot qualify an upstream outcome",
            ));
        }
    }
    if evidence.status.is_none() {
        // The returned refusal remains incomplete. The background waiter owns
        // the direct child until it can actually reap it; no status is invented.
        reaper::submit(child);
    }
    finish_capture(
        evidence,
        failure,
        &mut stdout,
        &mut stderr,
        response.as_file_mut(),
        options,
    )
}

#[cfg(unix)]
fn finish_capture(
    mut evidence: ProcessEvidence,
    mut failure: Option<TransportFailure>,
    stdout: &mut File,
    stderr: &mut File,
    response: &mut File,
    options: &EvaluationOptions,
) -> (ProcessEvidence, Option<TransportFailure>) {
    match (
        capture(stdout, options.max_evidence_bytes_per_stream),
        capture(stderr, options.max_evidence_bytes_per_stream),
        capture(response, options.max_evidence_bytes_per_stream),
    ) {
        (Ok((out, out_total)), Ok((err, err_total)), Ok((wire, wire_total))) => {
            evidence.stdout = out;
            evidence.stderr = err;
            evidence.stdout_bytes = out_total;
            evidence.stderr_bytes = err_total;
            evidence.response = wire;
            evidence.response_bytes = wire_total;
            let complete = out_total <= options.max_evidence_bytes_per_stream
                && err_total <= options.max_evidence_bytes_per_stream
                && wire_total <= options.max_evidence_bytes_per_stream;
            evidence.raw_complete = complete && evidence.group_drained && !evidence.forced_cleanup;
            if !complete && failure.is_none() {
                failure = Some(issue(
                    TransportIssue::OutputLimit,
                    "raw output exceeded the caller's capture bound; retained prefixes are incomplete",
                ));
            }
        }
        (out, err, wire) => {
            if let Ok((bytes, total)) = out {
                evidence.stdout = bytes;
                evidence.stdout_bytes = total;
            }
            if let Ok((bytes, total)) = err {
                evidence.stderr = bytes;
                evidence.stderr_bytes = total;
            }
            if let Ok((bytes, total)) = wire {
                evidence.response = bytes;
                evidence.response_bytes = total;
            }
            if failure.is_none() {
                failure = Some(issue(
                    TransportIssue::Capture,
                    "could not read complete file-backed process output",
                ));
            }
        }
    }
    (evidence, failure)
}

#[cfg(all(test, unix))]
mod tests;

#[cfg(not(unix))]
pub(super) fn run(
    _node: &OsStr,
    _input: &[u8],
    _options: &EvaluationOptions,
) -> (ProcessEvidence, Option<TransportFailure>) {
    (
        empty(),
        Some(issue(
            TransportIssue::ProcessGroup,
            "this opt-in producer requires a POSIX process group",
        )),
    )
}
