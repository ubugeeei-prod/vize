//! Synthetic process controls only; these never execute Vize or a typechecker.
use super::*;

mod process_identity;
mod review;

fn records(root: &Path) -> Vec<Value> {
    journal_rows(&fs::read(root.join("commands.jsonl")).unwrap(), true)
}

fn journal_rows(bytes: &[u8], sealed: bool) -> Vec<Value> {
    let complete = bytes
        .iter()
        .rposition(|byte| *byte == b'\n')
        .map_or(0, |index| index + 1);
    if sealed {
        assert_eq!(
            complete,
            bytes.len(),
            "sealed journal has an incomplete final row"
        );
    }
    std::str::from_utf8(&bytes[..complete])
        .unwrap()
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect()
}

#[test]
fn live_journal_ignores_only_an_unfinished_final_row_without_rewriting_it() {
    let root = tempfile::tempdir().unwrap();
    let bytes = b"{\"event\":\"start\"}\n{\"event\":\"spawn";
    fs::write(root.path().join("commands.jsonl"), bytes).unwrap();
    assert_eq!(journal_rows(bytes, false), [json!({"event":"start"})]);
    assert!(std::panic::catch_unwind(|| records(root.path())).is_err());
    assert!(std::panic::catch_unwind(|| journal_rows(b"invalid\n{\"event\":", false)).is_err());
    assert_eq!(fs::read(root.path().join("commands.jsonl")).unwrap(), bytes);
}

struct Supervisor {
    child: Child,
    root: PathBuf,
    cleaned: bool,
}

impl Drop for Supervisor {
    fn drop(&mut self) {
        let _ = self.stop();
    }
}

impl Supervisor {
    fn writer(&self) -> io::Result<Option<process_identity::Identity>> {
        let bytes = match fs::read_to_string(self.root.join("writer.pid")) {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(error),
        };
        let pid = bytes.parse().map_err(io::Error::other)?;
        process_identity::live_writer(pid, self.child.id())
    }

    fn stop(&mut self) -> io::Result<()> {
        if self.cleaned {
            return Ok(());
        }
        let deadline = Instant::now() + Duration::from_secs(2);
        let writer = self.writer();
        if self.child.try_wait()?.is_none() {
            self.child.kill()?;
        }
        while self.child.try_wait()?.is_none() {
            if Instant::now() >= deadline {
                return Err(io::Error::new(
                    io::ErrorKind::TimedOut,
                    "synthetic supervisor did not stop",
                ));
            }
            thread::sleep(Duration::from_millis(5));
        }
        // The synthetic writer's kernel parent-death guard covers the window
        // before either journal or independent PID receipt exists. A known
        // identity is checked read-only, never signalled after its parent dies.
        self.cleaned = true;
        if let Some(identity) = writer? {
            process_identity::retired(identity, deadline)?;
        }
        Ok(())
    }
}

fn supervisor(root: &Path) -> Supervisor {
    let child = Command::new(std::env::current_exe().unwrap())
        .args([
            "--exact",
            "check_declaration_fallthrough_attrs_cli::process::linux::tests::synthetic_supervisor",
            "--ignored",
        ])
        .env("VIZE_FALLTHROUGH_SYNTHETIC_ROOT", root)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .unwrap();
    Supervisor {
        child,
        root: root.to_path_buf(),
        cleaned: false,
    }
}

fn live_spawn_receipt(journal: &[u8], pid: u32) -> bool {
    let rows = journal_rows(journal, false);
    rows.iter()
        .any(|row| row["event"] == "spawned" && row["pid"] == pid)
        && !rows.iter().any(|row| row["event"] == "end")
}

fn ready_writer(supervisor: &Supervisor) -> process_identity::Identity {
    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        if let Ok(Some(identity)) = supervisor.writer()
            && fs::read(supervisor.root.join("killed-declaration.stdout.bin"))
                .is_ok_and(|b| b == b"durable-prefix")
            && fs::read(supervisor.root.join("killed-declaration.stderr.bin"))
                .is_ok_and(|b| b == b"durable-error")
            && let Ok(journal) = fs::read(supervisor.root.join("commands.jsonl"))
            && live_spawn_receipt(&journal, identity.pid)
        {
            return identity;
        }
        assert!(
            Instant::now() < deadline,
            "synthetic supervisor did not expose its durable prefix"
        );
        thread::sleep(Duration::from_millis(10));
    }
}

#[test]
fn complete_process_preserves_binary_streams_and_declared_command() {
    let root = tempfile::tempdir().unwrap();
    let evidence = Evidence::at(root.path().to_path_buf(), Duration::from_secs(5)).unwrap();
    let output = evidence.capture("binary", "consumer", Command::new("node").args([
        "-e", "process.stdout.write(Buffer.from([0,255,10]));process.stderr.write(Buffer.from([128,0]));process.exitCode=2"
    ])).unwrap();
    assert_eq!(output.status.code(), Some(2));
    assert_eq!(output.stdout, [0, 255, 10]);
    assert_eq!(output.stderr, [128, 0]);
    let rows = records(root.path());
    assert_eq!(
        rows.iter()
            .map(|row| row["event"].as_str().unwrap())
            .collect::<Vec<_>>(),
        ["fixture-start", "start", "spawned", "end"]
    );
    assert_eq!(rows[1]["programBytes"], json!(b"node"));
    assert_eq!(rows[1]["case"], "binary");
    assert_eq!(rows[1]["phase"], "consumer");
    assert_eq!(rows[2]["pid"], rows[3]["pid"]);
    assert_eq!(rows[3]["wait"]["complete"], true);
}

#[test]
fn timed_out_writer_retains_both_partial_streams_and_stops_only_owned_session() {
    let root = tempfile::tempdir().unwrap();
    let evidence = Evidence::at(root.path().to_path_buf(), Duration::from_secs(2)).unwrap();
    let mut sentinel = Command::new("node")
        .arg(test_program("keep-alive.cjs"))
        .spawn()
        .unwrap();
    let result = evidence.capture("partial", "declaration", Command::new("node").args([
        "-e", "process.stdout.write('partial-out');process.stderr.write('partial-err');setInterval(()=>{},1000)"
    ]));
    let sentinel_alive = sentinel.try_wait().unwrap().is_none();
    sentinel.kill().unwrap();
    sentinel.wait().unwrap();
    assert!(sentinel_alive);
    assert_eq!(result.unwrap_err().kind(), io::ErrorKind::TimedOut);
    assert_eq!(
        fs::read(root.path().join("partial-declaration.stdout.bin")).unwrap(),
        b"partial-out"
    );
    assert_eq!(
        fs::read(root.path().join("partial-declaration.stderr.bin")).unwrap(),
        b"partial-err"
    );
    let rows = records(root.path());
    assert!(rows.iter().any(|row| row["event"] == "deadline"));
    assert_eq!(rows.last().unwrap()["cleanup"]["allWritersStopped"], true);
    assert_eq!(rows.last().unwrap()["wait"]["complete"], false);
}

#[test]
fn exited_leader_does_not_turn_a_live_descendant_into_success() {
    let root = tempfile::tempdir().unwrap();
    let evidence = Evidence::at(root.path().to_path_buf(), Duration::from_secs(2)).unwrap();
    let result = evidence.capture(
        "descendant",
        "consumer",
        Command::new("sh").args(["-c", "sleep 30 & child=$!; cat /proc/$child/stat > \"$1\"; printf 'leader-exited'; exit 0", "writer"]).arg(root.path().join("descendant.stat")),
    );
    assert_eq!(result.unwrap_err().kind(), io::ErrorKind::TimedOut);
    let rows = records(root.path());
    let ended = rows.last().unwrap();
    assert_eq!(ended["cleanup"]["allWritersStopped"], true);
    assert_eq!(ended["status"]["code"], 0);
    assert_eq!(ended["wait"]["complete"], false);
    let (identity, state) =
        process_identity::parse(&fs::read(root.path().join("descendant.stat")).unwrap()).unwrap();
    assert!(
        !matches!(state, 'Z' | 'X'),
        "the independent receipt observed a live descendant"
    );
    process_identity::retired(identity, Instant::now() + Duration::from_secs(1)).unwrap();
}

#[test]
fn sequential_commands_share_one_fixture_deadline() {
    let root = tempfile::tempdir().unwrap();
    let mut evidence = Evidence::at(root.path().to_path_buf(), Duration::from_secs(5)).unwrap();
    evidence
        .capture(
            "first",
            "declaration",
            Command::new("node").args(["-e", "setTimeout(()=>{},100)"]),
        )
        .unwrap();
    // Advance the fixture clock after the real first command. The second
    // command fits a fresh five seconds but cannot fit the remaining two.
    evidence.started = Instant::now() - Duration::from_secs(3);
    let result = evidence.capture(
        "second",
        "consumer",
        Command::new("node").args(["-e", "setTimeout(()=>{},3000)"]),
    );
    assert_eq!(result.unwrap_err().kind(), io::ErrorKind::TimedOut);
    let rows = records(root.path());
    assert_eq!(rows.iter().filter(|row| row["event"] == "start").count(), 2);
    assert_eq!(
        rows.iter().filter(|row| row["event"] == "deadline").count(),
        1
    );
    assert_eq!(rows.last().unwrap()["case"], "second");
}

#[test]
#[ignore = "synthetic supervisor entered only by the hard-kill custody control"]
fn synthetic_supervisor() {
    let root = std::env::var_os("VIZE_FALLTHROUGH_SYNTHETIC_ROOT").unwrap();
    let root = PathBuf::from(root);
    let evidence = Evidence::at(root.clone(), Duration::from_secs(10)).unwrap();
    let parent = std::process::id() as libc::pid_t;
    let mut command = Command::new("node");
    command.args(["-e", "require('node:fs').writeFileSync(process.argv[1],String(process.pid));process.stdout.write('durable-prefix');process.stderr.write('durable-error');setInterval(()=>{},1000)"]).arg(root.join("writer.pid"));
    // This control has exactly one Node writer and no grandchildren. Kernel
    // parent death retires it even if a spawn receipt never finishes. This
    // test-only guard makes no claim about CI's production cancellation tree.
    // The fork hook uses only syscalls and nonallocating OS-code errors.
    unsafe {
        command.pre_exec(move || {
            if libc::prctl(
                libc::PR_SET_PDEATHSIG,
                libc::SIGKILL as libc::c_ulong,
                0 as libc::c_ulong,
                0 as libc::c_ulong,
                0 as libc::c_ulong,
            ) == -1
            {
                return Err(io::Error::last_os_error());
            }
            if libc::getppid() != parent {
                return Err(io::Error::from_raw_os_error(libc::ECHILD));
            }
            Ok(())
        });
    }
    evidence
        .capture("killed", "declaration", &mut command)
        .unwrap();
}

#[test]
fn hard_killed_supervisor_keeps_real_starts_and_partial_streams_without_fake_end() {
    let root = tempfile::tempdir().unwrap();
    let mut supervisor = supervisor(root.path());
    let identity = ready_writer(&supervisor);
    supervisor.stop().unwrap();
    process_identity::retired(identity, Instant::now() + Duration::from_secs(1)).unwrap();
    let rows = records(root.path());
    assert!(rows.iter().any(|row| row["event"] == "start"));
    assert!(rows.iter().any(|row| row["event"] == "spawned"));
    assert!(!rows.iter().any(|row| row["event"] == "end"));
    assert_eq!(
        fs::read(root.path().join("killed-declaration.stdout.bin")).unwrap(),
        b"durable-prefix"
    );
    assert_eq!(
        fs::read(root.path().join("killed-declaration.stderr.bin")).unwrap(),
        b"durable-error"
    );
}

#[test]
fn hard_kill_cleanup_does_not_depend_on_a_complete_spawn_receipt() {
    for truncated in [false, true] {
        let root = tempfile::tempdir().unwrap();
        let supervisor = supervisor(root.path());
        let identity = ready_writer(&supervisor);
        let journal = root.path().join("commands.jsonl");
        if truncated {
            fs::write(&journal, b"{\"event\":\"spawned\"").unwrap();
        } else {
            fs::remove_file(&journal).unwrap();
        }
        drop(supervisor);
        process_identity::retired(identity, Instant::now() + Duration::from_secs(1)).unwrap();
    }
}
