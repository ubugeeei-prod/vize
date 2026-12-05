//! Review controls for observable status, path bytes and strict deadline edges.
use super::*;
use std::os::unix::ffi::OsStringExt;

#[test]
fn non_utf8_paths_retain_exact_bytes_without_panicking() {
    let root = tempfile::tempdir().unwrap();
    let directory = root
        .path()
        .join(std::ffi::OsString::from_vec(vec![b'p', 255, 128]));
    let evidence = Evidence::at(directory.clone(), Duration::from_secs(5)).unwrap();
    let output = evidence
        .capture(
            "path",
            "consumer",
            Command::new("sh")
                .arg(test_program("exact-output.sh"))
                .current_dir(&directory),
        )
        .unwrap();
    assert!(output.status.success());
    assert_eq!(output.stdout, b"exact");
    let rows = records(&directory);
    let start = &rows[1];
    assert!(start["cwd"].is_null());
    assert!(start["stdout"].is_null());
    assert!(start["stderr"].is_null());
    assert_eq!(
        start["cwdBytes"],
        json!(directory.as_os_str().as_encoded_bytes())
    );
    assert_eq!(
        start["stdoutBytes"],
        json!(
            directory
                .join("path-consumer.stdout.bin")
                .as_os_str()
                .as_encoded_bytes()
        )
    );
    assert_eq!(
        start["stderrBytes"],
        json!(
            directory
                .join("path-consumer.stderr.bin")
                .as_os_str()
                .as_encoded_bytes()
        )
    );
}

#[test]
fn observed_signal_remains_distinct_from_an_exit_code_or_missing_status() {
    let root = tempfile::tempdir().unwrap();
    let evidence = Evidence::at(root.path().to_path_buf(), Duration::from_secs(5)).unwrap();
    let output = evidence
        .capture(
            "signal",
            "consumer",
            Command::new("sh").arg(test_program("terminate-self.sh")),
        )
        .unwrap();
    assert_eq!(output.status.signal(), Some(libc::SIGTERM));
    assert_eq!(
        records(root.path()).last().unwrap()["status"],
        json!({"code":null,"signal":libc::SIGTERM,"observed":true})
    );
}

#[test]
fn an_already_exited_child_cannot_complete_after_the_fixture_deadline() {
    let root = tempfile::tempdir().unwrap();
    let mut evidence = Evidence::at(root.path().to_path_buf(), Duration::from_secs(5)).unwrap();
    let mut command = Command::new("sh");
    command.arg(test_program("exit-success.sh"));
    unsafe {
        command.pre_exec(|| {
            if libc::setsid() == -1 {
                Err(io::Error::last_os_error())
            } else {
                Ok(())
            }
        });
    }
    let mut owned = OwnedChild {
        child: command.spawn().unwrap(),
        cleanup_attempted: false,
    };
    let ready = Instant::now() + Duration::from_secs(2);
    loop {
        let mut info: libc::siginfo_t = unsafe { std::mem::zeroed() };
        let result = unsafe {
            libc::waitid(
                libc::P_PID,
                owned.child.id(),
                &mut info,
                libc::WEXITED | libc::WNOHANG | libc::WNOWAIT,
            )
        };
        assert_eq!(result, 0);
        if unsafe { info.si_pid() } != 0 {
            break;
        }
        assert!(Instant::now() < ready);
        thread::sleep(Duration::from_millis(5));
    }
    evidence.started = Instant::now() - evidence.budget;
    assert_eq!(
        evidence.wait(owned.child.id()).unwrap_err().kind(),
        io::ErrorKind::TimedOut
    );
    assert!(
        records(root.path())
            .iter()
            .any(|row| row["event"] == "deadline")
    );
    process_session::cleanup_session(owned.child.id()).unwrap();
    owned.cleanup_attempted = true;
    assert!(owned.child.wait().unwrap().success());
}
