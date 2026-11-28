//! One fresh observer owns exactly one native target and its real PTY.
#[cfg(not(target_os = "linux"))]
compile_error!("this diagnostic requires Linux PTY, pidfd and rusage semantics");
use nix::{
    pty::{Winsize, openpty},
    sys::{
        resource::{UsageWho, getrusage},
        signal::{self, SigHandler, Signal},
        time::TimeValLike,
        wait::WaitStatus,
    },
};
use rustix::io::{FdFlags, fcntl_getfd, fcntl_setfd};
use serde_json::{Value, json};
use std::{
    error::Error,
    fs::{self, File},
    path::Path,
    process::{Command, Stdio},
    time::Instant,
};
mod process;
mod support;
use process::OwnedChild;
use support::{attrs, drain, sha_file, write_json};
type Result<T> = std::result::Result<T, Box<dyn Error>>;

fn observe(config: Value, out: &Path) -> Result<Value> {
    let request_start = Instant::now();
    let observer_before = getrusage(UsageWho::RUSAGE_SELF)?;
    // Sole child, exact native wait: raw waited-child maximum RSS, not a delta.
    let empty = getrusage(UsageWho::RUSAGE_CHILDREN)?;
    assert_eq!(empty.user_time().num_microseconds(), 0);
    assert_eq!(empty.system_time().num_microseconds(), 0);
    assert_eq!(empty.max_rss(), 0);
    // SAFETY: before threads/spawn, select a native default, not a Rust callback.
    // This prevents inherited auto-reaping and keeps our child PID unreused.
    let _ = unsafe { signal::signal(Signal::SIGCHLD, SigHandler::SigDfl) }?;
    let binary = Path::new(config["binary"].as_str().ok_or("binary path")?);
    assert_eq!(
        sha_file(binary)?,
        config["binary_sha256"].as_str().ok_or("binary hash")?
    );
    let scenario = config["scenario"].as_str().ok_or("scenario")?;
    let environment = config["environment"]
        .as_object()
        .ok_or("environment")?
        .iter()
        .map(|(key, value)| {
            Ok((
                key.clone(),
                value.as_str().ok_or("environment string")?.to_owned(),
            ))
        })
        .collect::<Result<Vec<_>>>()?;
    fs::create_dir(out)?;
    write_json(&out.join("launch.json"), &config)?;
    let terminal = openpty(
        Some(&Winsize {
            ws_row: 24,
            ws_col: 80,
            ws_xpixel: 0,
            ws_ypixel: 0,
        }),
        None,
    )?;
    // Nix openpty does not set CLOEXEC. Only the deliberate stdio clones belong
    // in the target; it must not inherit the observer master/retained slave.
    for fd in [&terminal.master, &terminal.slave] {
        fcntl_setfd(fd, fcntl_getfd(fd)? | FdFlags::CLOEXEC)?;
    }
    let before = attrs(&terminal.slave)?;
    let cold_start = Instant::now();
    let child = Command::new(binary)
        .arg(scenario)
        .env_clear()
        .envs(environment)
        .stdin(Stdio::from(terminal.slave.try_clone()?))
        .stdout(Stdio::from(terminal.slave.try_clone()?))
        .stderr(Stdio::piped())
        .spawn()?;
    let mut owned = OwnedChild::new(child);
    let output = drain(
        File::from(terminal.master),
        &out.join("pty-transcript.bin"),
        true,
    );
    let errors = drain(
        owned.child.stderr.take().ok_or("child stderr")?,
        &out.join("stderr.txt"),
        false,
    );
    let completed = owned.run();
    let primary_error = completed.as_ref().err().map(|error| error.to_string());
    // Attempt all independent finalization steps even after a failed native wait.
    let cleanup = owned.cleanup();
    let cold_wall_ns = u64::try_from(cold_start.elapsed().as_nanos())?;
    let usage = getrusage(UsageWho::RUSAGE_CHILDREN);
    let after = attrs(&terminal.slave);
    drop(terminal.slave);
    let output_result = output.finish();
    let error_result = errors.finish();
    let parent_after = getrusage(UsageWho::RUSAGE_SELF);
    let status = completed
        .as_ref()
        .ok()
        .map(|value| value.status)
        .or_else(|| cleanup.as_ref().ok().and_then(|value| *value));
    let (exit, terminated_signal) = match status {
        Some(WaitStatus::Exited(waited, code)) if waited.as_raw() == owned.raw_pid => {
            (Some(code), None)
        }
        Some(WaitStatus::Signaled(waited, signal, _)) if waited.as_raw() == owned.raw_pid => {
            (None, Some(signal as i32))
        }
        _ => (None, None),
    };
    let transcript = out.join("pty-transcript.bin");
    let stderr = out.join("stderr.txt");
    let value = json!({"launch": config, "native_pid": owned.raw_pid,
        "complete": primary_error.is_none() && cleanup.is_ok() && usage.is_ok() && after.is_ok()
            && output_result.is_ok() && error_result.is_ok() && parent_after.is_ok() && status.is_some(),
        "primary_error": primary_error, "cleanup_error": cleanup.as_ref().err().map(|error| error.to_string()),
        "rusage_error": usage.as_ref().err().map(|error| error.to_string()),
        "observer_rusage_error": parent_after.as_ref().err().map(|error| error.to_string()),
        "exit": exit, "terminated_signal": terminated_signal, "wait_status": format!("{status:?}"),
        "timed_out": completed.as_ref().ok().map(|value| value.timed_out),
        "cancelled": completed.as_ref().ok().map(|value| value.cancelled), "cold_wall_ns": cold_wall_ns,
        "cold_user_ns": usage.as_ref().ok().map(|value| value.user_time().num_microseconds() * 1000),
        "cold_system_ns": usage.as_ref().ok().map(|value| value.system_time().num_microseconds() * 1000),
        "cold_cpu_ns": usage.as_ref().ok().map(|value| (value.user_time().num_microseconds() + value.system_time().num_microseconds()) * 1000),
        "process_max_rss_kib": usage.as_ref().ok().map(|value| value.max_rss()), "pty_before": before,
        "pty_after": after.as_ref().ok(), "pty_after_error": after.as_ref().err().map(|error| error.to_string()),
        "pty_bytes": fs::metadata(&transcript).ok().map(|value| value.len()), "pty_sha256": sha_file(&transcript).ok(),
        "stderr_sha256": sha_file(&stderr).ok(), "pty_reader_error": output_result.err(), "stderr_reader_error": error_result.err(),
        "request_wall_ns": u64::try_from(request_start.elapsed().as_nanos())?,
        "observer_cpu_ns": parent_after.as_ref().ok().map(|value| ((value.user_time() - observer_before.user_time()).num_microseconds()
            + (value.system_time() - observer_before.system_time()).num_microseconds()) * 1000),
        "rusage_scope": "fresh observer, one direct target; raw waited-child maximum RSS, not a sum or subtracted peak"});
    write_json(&out.join("observation.json"), &value)?;
    Ok(value)
}
fn main() -> Result<()> {
    let args = std::env::args().skip(1).collect::<Vec<_>>();
    assert_eq!(args.len(), 2);
    let config = serde_json::from_slice(&fs::read(&args[0])?)?;
    match observe(config, Path::new(&args[1])) {
        Ok(value) => {
            println!("{}", value);
            Ok(())
        }
        Err(error) => {
            let failed = json!({"complete": false, "early_failure": error.to_string()});
            fs::create_dir_all(&args[1])?;
            write_json(&Path::new(&args[1]).join("failure.json"), &failed)?;
            Err(error)
        }
    }
}
