//! A new ten-minute fixture deadline, inside the unchanged twenty-minute CI job.
//! All eleven cases and their original twenty-two commands share this deadline.
use super::{Command, Output, io};
use serde_json::{Value, json};
use std::{
    fs::{self, OpenOptions},
    io::Write,
    os::unix::{
        fs::OpenOptionsExt,
        process::{CommandExt, ExitStatusExt},
    },
    path::{Path, PathBuf},
    process::{Child, Stdio},
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

// Fixture-local copy of the existing project_deadline session
// primitive: canonical module discovery forbids importing that private tool
// module by path. Its original controls remain intact; a failed rescan now
// retires already-stopped groups before returning. The unreaped
// leader prevents PID/session identity reuse through cleanup.
mod process_session;

pub(crate) struct Evidence {
    directory: PathBuf,
    started: Instant,
    budget: Duration,
}

impl Evidence {
    pub(crate) fn new() -> io::Result<Self> {
        let root = std::env::var_os("VIZE_FALLTHROUGH_EVIDENCE")
            .map(PathBuf::from)
            .unwrap_or_else(|| std::env::temp_dir().join("vize-fallthrough-evidence"));
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(io::Error::other)?
            .as_nanos();
        Self::at(
            root.join(format!("{}-{stamp}", std::process::id())),
            Duration::from_secs(600),
        )
    }

    fn at(directory: PathBuf, budget: Duration) -> io::Result<Self> {
        fs::create_dir_all(&directory)?;
        let evidence = Self {
            directory,
            started: Instant::now(),
            budget,
        };
        evidence.record(json!({
            "event":"fixture-start", "harnessPid":std::process::id(),
            "source":std::env::var("GITHUB_SHA").ok(), "fixtureDeadlineMs":budget.as_millis(),
            "scope":"new shared fixture deadline; original CI job remains twenty minutes; no latency qualification"
        }))?;
        Ok(evidence)
    }

    fn record(&self, row: Value) -> io::Result<()> {
        let mut file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(self.directory.join("commands.jsonl"))?;
        serde_json::to_writer(&mut file, &row).map_err(io::Error::other)?;
        file.write_all(b"\n")?;
        file.sync_all()
    }

    pub(crate) fn capture(
        &self,
        case: &str,
        phase: &str,
        command: &mut Command,
    ) -> io::Result<Output> {
        assert!(
            case.bytes()
                .chain(phase.bytes())
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
        );
        let prefix = format!("{case}-{phase}");
        let stdout_path = self.directory.join(format!("{prefix}.stdout.bin"));
        let stderr_path = self.directory.join(format!("{prefix}.stderr.bin"));
        // The original Command::output used null stdin. Direct synchronized
        // files retain bytes while a child is alive, without pipe reader threads.
        let stream = |path: &Path| {
            OpenOptions::new()
                .write(true)
                .create_new(true)
                .custom_flags(libc::O_DSYNC)
                .open(path)
        };
        let stdout = stream(&stdout_path)?;
        let stderr = stream(&stderr_path)?;
        self.record(json!({
            "event":"start", "case":case, "phase":phase,
            "programBytes":command.get_program().as_encoded_bytes(),
            "argvBytes":command.get_args().map(|arg|arg.as_encoded_bytes()).collect::<Vec<_>>(),
            "cwd":command.get_current_dir().and_then(Path::to_str),
            "cwdBytes":command.get_current_dir().map(|path|path.as_os_str().as_encoded_bytes()),
            "explicitEnvironment":command.get_envs().map(|(key,value)|json!({
                "keyBytes":key.as_encoded_bytes(), "valueBytes":value.map(|value|value.as_encoded_bytes())
            })).collect::<Vec<_>>(),
            "stdout":stdout_path.to_str(), "stderr":stderr_path.to_str(),
            "stdoutBytes":stdout_path.as_os_str().as_encoded_bytes(),
            "stderrBytes":stderr_path.as_os_str().as_encoded_bytes(),
            "elapsedMs":self.started.elapsed().as_millis()
        }))?;
        if self.started.elapsed() >= self.budget {
            self.record(json!({"event":"not-started-deadline", "case":case, "phase":phase}))?;
            return Err(io::Error::new(
                io::ErrorKind::TimedOut,
                "shared fallthrough fixture deadline exhausted before spawn",
            ));
        }
        command.stdin(Stdio::null()).stdout(stdout).stderr(stderr);
        // No wrapper changes the original executable, arguments or environment.
        unsafe {
            command.pre_exec(|| {
                if libc::setsid() == -1 {
                    Err(io::Error::last_os_error())
                } else {
                    Ok(())
                }
            });
        }
        let child = command.spawn()?;
        let mut owned = OwnedChild {
            child,
            cleanup_attempted: false,
        };
        let pid = owned.child.id();
        self.record(
            json!({"event":"spawned", "case":case, "phase":phase, "pid":pid, "session":pid}),
        )?;
        let waited = self.wait(pid);
        let cleanup = process_session::cleanup_session(pid);
        if cleanup.is_err() {
            // The leader is still unreaped, so this session/group identity
            // cannot have been recycled. Preserve failed full cleanup credit.
            let _ = owned.child.kill();
            unsafe {
                libc::kill(-(pid as i32), libc::SIGKILL);
            }
        }
        owned.cleanup_attempted = true;
        // Cleanup is bounded and must stop every writer before raw files are
        // read. Never wait/join indefinitely after failed cleanup.
        let status = owned.child.try_wait();
        self.record(json!({
            "event":"end", "case":case, "phase":phase, "pid":pid,
            "wait":match &waited { Ok(())=>json!({"complete":true}), Err(error)=>json!({"complete":false,"error":error.to_string()}) },
            "cleanup":match &cleanup { Ok(value)=>value.clone(), Err(error)=>json!({"error":error}) },
            "status":match &status { Ok(value)=>json!({"code":value.and_then(|status|status.code()),"signal":value.and_then(|status|status.signal()),"observed":value.is_some()}), Err(error)=>json!({"error":error.to_string()}) },
            "elapsedMs":self.started.elapsed().as_millis()
        }))?;
        waited?;
        cleanup.map_err(io::Error::other)?;
        let status = status?.ok_or_else(|| {
            io::Error::other("owned process remains unreaped after bounded cleanup")
        })?;
        Ok(Output {
            status,
            stdout: fs::read(stdout_path)?,
            stderr: fs::read(stderr_path)?,
        })
    }

    fn wait(&self, pid: u32) -> io::Result<()> {
        loop {
            let mut info: libc::siginfo_t = unsafe { std::mem::zeroed() };
            if unsafe {
                libc::waitid(
                    libc::P_PID,
                    pid,
                    &mut info,
                    libc::WEXITED | libc::WNOHANG | libc::WNOWAIT,
                )
            } != 0
            {
                return Err(io::Error::last_os_error());
            }
            if unsafe { info.si_pid() } != 0 {
                let members = process_session::session_members(pid).map_err(io::Error::other)?;
                if members.iter().all(|member| matches!(member.2, 'Z' | 'X'))
                    && self.started.elapsed() < self.budget
                {
                    return Ok(());
                }
            }
            if self.started.elapsed() >= self.budget {
                self.record(json!({"event":"deadline", "pid":pid, "sessionMembers":process_session::session_members(pid)}))?;
                return Err(io::Error::new(
                    io::ErrorKind::TimedOut,
                    "shared ten-minute fallthrough fixture deadline exhausted",
                ));
            }
            thread::sleep(Duration::from_millis(10));
        }
    }
}

struct OwnedChild {
    child: Child,
    cleanup_attempted: bool,
}
impl Drop for OwnedChild {
    fn drop(&mut self) {
        if !self.cleanup_attempted {
            if process_session::cleanup_session(self.child.id()).is_err() {
                let _ = self.child.kill();
                unsafe {
                    libc::kill(-(self.child.id() as i32), libc::SIGKILL);
                }
            }
            let _ = self.child.try_wait();
        }
    }
}

// The reused cleanup helper's original synthetic tests resolve their same
// committed Node program through this fixture-local owner.
#[cfg(test)]
fn test_program(name: &str) -> PathBuf {
    super::super::root()
        .join("tools/commands/fixtures/project_deadline/programs")
        .join(name)
}

#[cfg(test)]
mod tests;
