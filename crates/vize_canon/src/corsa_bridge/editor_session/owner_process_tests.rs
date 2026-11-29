//! A session owned by another process: its lock keeps it through every sweep
//! while that process runs, even with files open in it (which Windows refuses
//! to delete), and the first sweep after the process is killed removes it.

use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};

use super::{GcLock, create_storage_in};

const CHILD_BASE: &str = "VIZE_CANON_SESSION_OWNER_BASE";
const READY: &str = "session-owner-ready";

/// Kills the owner even when the test fails before it gets there.
struct Owner(Child);

impl Owner {
    fn kill(&mut self) {
        self.0.kill().unwrap();
        self.0.wait().unwrap();
    }
}

impl Drop for Owner {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn sessions(base: &Path) -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = std::fs::read_dir(base)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| {
            path.file_name()
                .is_some_and(|name| name.to_string_lossy().starts_with("session-"))
        })
        .collect();
    found.sort();
    found
}

#[test]
fn a_killed_owner_session_is_kept_while_it_runs_and_reaped_after() {
    let base = tempfile::tempdir().unwrap();
    let mut owner = Owner(
        Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "corsa_bridge::editor_session::owner_process_tests::session_owner_child_waits_to_be_killed",
                "--ignored",
                "--nocapture",
                "--test-threads=1",
            ])
            .env(CHILD_BASE, base.path())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap(),
    );
    let mut output = BufReader::new(owner.0.stdout.take().unwrap());
    let mut line = std::string::String::new();
    loop {
        line.clear();
        assert_ne!(output.read_line(&mut line).unwrap(), 0);
        if line.trim_end() == READY {
            break;
        }
    }
    let owned = sessions(base.path());
    assert_eq!(owned.len(), 1);
    let payload = owned[0].join("projects/p/App.vue.ts");

    // A sweep by a second session start never enters the live owner's tree.
    let second = create_storage_in(base.path()).unwrap();
    GcLock::acquire(base.path())
        .unwrap()
        .reap_abandoned_sessions();
    assert_eq!(
        std::fs::read_to_string(&payload).unwrap(),
        "export const live = true;\n"
    );

    owner.kill();
    GcLock::acquire(base.path())
        .unwrap()
        .reap_abandoned_sessions();
    let second_root = second.directory.as_ref().unwrap().path().to_path_buf();
    assert_eq!(sessions(base.path()), vec![second_root.clone()]);
    drop(second);
    assert!(!second_root.exists());
}

#[test]
#[ignore = "subprocess helper for a_killed_owner_session_is_kept_while_it_runs_and_reaped_after"]
fn session_owner_child_waits_to_be_killed() {
    let base = PathBuf::from(std::env::var_os(CHILD_BASE).unwrap());
    let storage = create_storage_in(&base).unwrap();
    let payload = storage
        .directory
        .as_ref()
        .unwrap()
        .path()
        .join("projects/p/App.vue.ts");
    std::fs::create_dir_all(payload.parent().unwrap()).unwrap();
    std::fs::write(&payload, "export const live = true;\n").unwrap();
    // Held open like a native reader's handle until the process dies.
    let _reader = std::fs::File::open(&payload).unwrap();
    let mut stdout = std::io::stdout();
    // The harness has already written the test's name on this line.
    writeln!(stdout, "\n{READY}").unwrap();
    stdout.flush().unwrap();
    // Ends by itself only when the parent is gone, so it can never outlive it.
    std::io::stdin().read_line(&mut Default::default()).unwrap();
}
