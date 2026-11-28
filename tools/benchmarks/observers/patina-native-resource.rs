//! One external child only. Production crates and the measured observer are unchanged.
//! The libc types and serde_json come from the exact normal Cargo build artifacts.

use serde_json::{Value, json};
use std::{
    fs::{self, File},
    io::{self, BufRead, BufReader, Write},
    mem::MaybeUninit,
    os::unix::process::ExitStatusExt,
    process::{Command, ExitCode, Stdio},
    time::{Duration, Instant},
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

fn invalid(message: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message)
}

fn proc_number(status: &str, key: &str) -> io::Result<u32> {
    let mut fields = status.lines().filter_map(|line| line.strip_prefix(key));
    let field = fields
        .next()
        .ok_or_else(|| invalid("missing process identity field"))?;
    if fields.next().is_some() {
        return Err(invalid("duplicate process identity field"));
    }
    let mut last = None;
    for value in field.split_whitespace() {
        last = Some(
            value
                .parse::<u32>()
                .map_err(|_| invalid("invalid process identity"))?,
        );
    }
    last.filter(|value| *value > 0)
        .ok_or_else(|| invalid("empty process identity"))
}

fn read_control(input: &mut impl BufRead) -> io::Result<Value> {
    let mut line = String::new();
    input.read_line(&mut line)?;
    if line.is_empty() || line.len() > 16_384 {
        return Err(invalid("missing or oversized control packet"));
    }
    serde_json::from_str(&line).map_err(|_| invalid("invalid control JSON"))
}

fn run() -> io::Result<bool> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    if args.len() < 4 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "expected receipt stdout stderr mode [command args]",
        ));
    }
    let mode = args[3].as_str();
    if !matches!(mode, "observe" | "invalid-selector" | "pre-ready-timeout") {
        return Err(invalid("unknown resource mode"));
    }
    if mode == "observe" && args.len() < 5 {
        return Err(invalid("missing target command"));
    }

    // Kernel identity is established before a target can be spawned. The final
    // namespace entries are the IDs observed by the process itself.
    let status = fs::read_to_string("/proc/self/status")?;
    let own_pid = std::process::id();
    let proc_pid = proc_number(&status, "NSpid:")?;
    let parent_pid = proc_number(&status, "PPid:")?;
    let group_id = proc_number(&status, "NSpgid:")?;
    let session_id = proc_number(&status, "NSsid:")?;
    if proc_pid != own_pid || group_id != own_pid || session_id != own_pid {
        return Err(invalid(
            "resource observer is not its own isolated group/session leader",
        ));
    }
    let stdin = io::stdin();
    let mut control = BufReader::new(stdin.lock());
    let hello = read_control(&mut control)?;
    let nonce = hello
        .get("nonce")
        .and_then(Value::as_str)
        .filter(|nonce| nonce.len() == 64 && nonce.bytes().all(|byte| byte.is_ascii_hexdigit()))
        .ok_or_else(|| invalid("missing resource nonce"))?;
    if hello.as_object().is_none_or(|value| value.len() != 6)
        || hello.get("schema").and_then(Value::as_str) != Some("vize.patina.resource-control.v1")
        || hello.get("observer_pid").and_then(Value::as_u64) != Some(u64::from(own_pid))
        || hello.get("caller_pid").and_then(Value::as_u64) != Some(u64::from(parent_pid))
        || hello.get("driver_sha256").and_then(Value::as_str)
            != Some(env!("PATINA_OBSERVER_DRIVER_SHA256"))
        || hello.get("dependency_source").and_then(Value::as_str)
            != Some(env!("PATINA_OBSERVER_SOURCE_SHA"))
    {
        return Err(invalid("resource caller/source identity mismatch"));
    }
    if mode == "pre-ready-timeout" {
        // Hosted negative control. No readiness or target exists on this path.
        std::thread::sleep(Duration::from_secs(2));
        return Err(invalid("pre-ready timeout control was not terminated"));
    }
    let ready = json!({
        "schema": "vize.patina.resource-ready.v1", "nonce": nonce,
        "observer_pid": own_pid, "parent_pid": parent_pid,
        "process_group_id": group_id, "session_id": session_id,
        "driver_sha256": env!("PATINA_OBSERVER_DRIVER_SHA256"),
        "dependency_source": env!("PATINA_OBSERVER_SOURCE_SHA"),
    });
    let line = format!("{ready}\n");
    File::create_new(format!("{}.ready.json", args[0]))?.write_all(line.as_bytes())?;
    {
        let stdout = io::stdout();
        let mut output = stdout.lock();
        output.write_all(line.as_bytes())?;
        output.flush()?;
    }
    let ack = read_control(&mut control)?;
    if ack.as_object().is_none_or(|value| value.len() != 3)
        || ack.get("schema").and_then(Value::as_str) != Some("vize.patina.resource-ack.v1")
        || ack.get("nonce").and_then(Value::as_str) != Some(nonce)
        || ack.get("observer_pid").and_then(Value::as_u64) != Some(u64::from(own_pid))
    {
        return Err(invalid("missing authenticated resource acknowledgement"));
    }
    if mode == "invalid-selector" {
        Snapshot::read_selector(libc::c_int::MAX)?;
        return Err(invalid(
            "kernel unexpectedly accepted an invalid resource selector",
        ));
    }
    let command = &args[4..];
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
        "schema": "vize.patina.child-resource.v1", "observer_pid": own_pid,
        "parent_pid": parent_pid, "process_group_id": group_id, "session_id": session_id,
        "nonce": nonce,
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
