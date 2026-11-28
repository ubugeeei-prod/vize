//! One external child only. Production crates and the measured observer are unchanged.
//! The libc types and serde_json come from the exact normal Cargo build artifacts.

use serde_json::{Value, json};
use std::{
    fs::File,
    io::{self, Write},
    mem::MaybeUninit,
    os::unix::process::ExitStatusExt,
    process::{Command, ExitCode, Stdio},
    time::Instant,
};

struct Snapshot(libc::rusage);

impl Snapshot {
    fn read() -> io::Result<Self> {
        Self::read_selector(libc::RUSAGE_CHILDREN)
    }

    fn read_selector(selector: libc::c_int) -> io::Result<Self> {
        let mut usage = MaybeUninit::<libc::rusage>::zeroed();
        // SAFETY: `usage` owns suitably aligned writable storage of the exact
        // platform libc::rusage type. libc retains no pointer after the call.
        // The observation uses RUSAGE_CHILDREN. The negative control uses an
        // invalid selector, which getrusage rejects through its return/errno.
        let result = unsafe { libc::getrusage(selector, usage.as_mut_ptr()) };
        if result != 0 {
            return Err(io::Error::last_os_error());
        }
        // SAFETY: The storage was entirely zeroed (valid for rusage's integer
        // and timeval fields), and successful getrusage initialized its output.
        Ok(Self(unsafe { usage.assume_init() }))
    }

    fn user_us(&self) -> i128 {
        i128::from(self.0.ru_utime.tv_sec) * 1_000_000 + i128::from(self.0.ru_utime.tv_usec)
    }

    fn system_us(&self) -> i128 {
        i128::from(self.0.ru_stime.tv_sec) * 1_000_000 + i128::from(self.0.ru_stime.tv_usec)
    }

    fn packet(&self) -> Value {
        let usage = &self.0;
        json!({
            "ru_utime": format!("{}.{:06}", usage.ru_utime.tv_sec, usage.ru_utime.tv_usec),
            "ru_stime": format!("{}.{:06}", usage.ru_stime.tv_sec, usage.ru_stime.tv_usec),
            "ru_maxrss": usage.ru_maxrss.to_string(),
            "ru_ixrss": usage.ru_ixrss.to_string(), "ru_idrss": usage.ru_idrss.to_string(),
            "ru_isrss": usage.ru_isrss.to_string(), "ru_minflt": usage.ru_minflt.to_string(),
            "ru_majflt": usage.ru_majflt.to_string(), "ru_nswap": usage.ru_nswap.to_string(),
            "ru_inblock": usage.ru_inblock.to_string(), "ru_oublock": usage.ru_oublock.to_string(),
            "ru_msgsnd": usage.ru_msgsnd.to_string(), "ru_msgrcv": usage.ru_msgrcv.to_string(),
            "ru_nsignals": usage.ru_nsignals.to_string(), "ru_nvcsw": usage.ru_nvcsw.to_string(),
            "ru_nivcsw": usage.ru_nivcsw.to_string(),
        })
    }
}

fn run() -> io::Result<bool> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    if args.len() == 1
        && args
            .first()
            .is_some_and(|arg| arg == "--invalid-resource-selector")
    {
        Snapshot::read_selector(libc::c_int::MAX)?;
        return Err(io::Error::other(
            "kernel unexpectedly accepted an invalid resource selector",
        ));
    }
    if args.len() < 4 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "expected receipt stdout stderr command [args]",
        ));
    }
    let command = &args[3..];
    let before = Snapshot::read()?;
    let started = Instant::now();
    let stdout = File::create_new(&args[1])?;
    let stderr = File::create_new(&args[2])?;
    let launched = Command::new(&command[0])
        .args(&command[1..])
        .stdin(Stdio::null())
        .stdout(stdout)
        .stderr(stderr)
        .spawn();
    let (status, signal, child_pid, launch_error) = match launched {
        Ok(mut child) => {
            let pid = child.id();
            let status = child.wait()?;
            (status.code(), status.signal(), Some(pid), Value::Null)
        }
        Err(error) => (
            None,
            None,
            None,
            json!({
                "type": format!("{:?}", error.kind()), "errno": error.raw_os_error(),
                "message": error.to_string(),
            }),
        ),
    };
    let elapsed = started.elapsed().as_nanos();
    let after = Snapshot::read()?;
    let success = status == Some(0) && signal.is_none() && launch_error.is_null();
    let packet = json!({
        "schema": "vize.patina.child-resource.v1", "observer_pid": std::process::id(),
        "observer": "rust-libc-getrusage", "driver_sha256": env!("PATINA_OBSERVER_DRIVER_SHA256"),
        "dependency_source": env!("PATINA_OBSERVER_SOURCE_SHA"),
        "child_pid": child_pid, "command": command,
        "returncode": status, "signal": signal, "launch_error": launch_error,
        "wall_ns": elapsed.to_string(), "before": before.packet(), "after": after.packet(),
        "cpu_user_us": (after.user_us() - before.user_us()).to_string(),
        "cpu_system_us": (after.system_us() - before.system_us()).to_string(),
        "rss_kib": after.0.ru_maxrss.to_string(), "platform": std::env::consts::OS,
        "scope": "one waited direct child; CPU includes its waited descendants; RSS follows Linux RUSAGE_CHILDREN largest-child high-water semantics; wall includes input loading, optional warmup, API work and summary; independent of the inner API wall window",
    });
    writeln!(File::create_new(&args[0])?, "{packet}")?;
    Ok(success)
}

fn main() -> ExitCode {
    match run() {
        Ok(true) => ExitCode::SUCCESS,
        Ok(false) => ExitCode::FAILURE,
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}
