#![cfg(test)]
// Process pipes require std's growable UTF-8 buffer and the reader threads
// require shared ownership; both are intentional at this test boundary.
#![expect(clippy::disallowed_types, reason = "fixtures use std strings")]
#![allow(
    dead_code,
    reason = "shared helpers serve different integration targets"
)]

use std::{
    io::{Read, Write},
    path::Path,
    process::{Child, ChildStdin, Command, ExitStatus, Stdio},
    sync::{Arc, Mutex, mpsc},
    thread::JoinHandle,
    time::{Duration, Instant},
};

use serde_json::Value;
use vize_carton::path::canonicalize_non_verbatim;
use vize_shared_lib::{String as CompactString, cstr};

mod capture;
use capture::Capture;

mod evidence;
use evidence::Evidence;

pub(crate) mod passive;
use passive::Passive;

mod protocol;
use protocol::read_message;

mod transaction_tests;

const MESSAGE_TIMEOUT: Duration = Duration::from_secs(20);
const PROCESS_EXIT_TIMEOUT: Duration = Duration::from_secs(5);
pub struct LspProcess {
    child: Option<Child>,
    stdin: Option<ChildStdin>,
    messages: mpsc::Receiver<Result<Value, CompactString>>,
    published_diagnostics: Arc<Mutex<Vec<Value>>>,
    stdout_reader: Option<JoinHandle<()>>,
    stderr_reader: Option<JoinHandle<()>>,
    stderr: Arc<Mutex<Vec<u8>>>,
    status: Option<ExitStatus>,
    capture: Option<Capture>,
    passive: Option<Passive>,
    evidence: Evidence,
    stdout_joined: Option<bool>,
    stderr_joined: Option<bool>,
}
impl LspProcess {
    pub fn spawn(project_root: &Path) -> Self {
        Self::spawn_with_stderr(project_root, Stdio::piped())
    }

    pub fn spawn_profiled(project_root: &Path, profile: &Path) -> Self {
        let mut command = Command::new(env!("CARGO_BIN_EXE_vize"));
        command
            .current_dir(project_root)
            .args(["lsp", "--profile-json"])
            .arg(profile);
        Self::spawn_command(command, Stdio::piped())
    }

    /// Spawns with a caller-chosen stderr (e.g. a pipe whose reader an editor
    /// already closed); only a piped stderr is captured for failure reports.
    pub fn spawn_with_stderr(project_root: &Path, stderr_target: Stdio) -> Self {
        let mut command = Command::new(env!("CARGO_BIN_EXE_vize"));
        command.current_dir(project_root).arg("lsp");
        Self::spawn_command(command, stderr_target)
    }

    /// Enable existing passive preparation logging only in this child.
    pub fn spawn_preparation_traced(project_root: &Path) -> Self {
        let mut command = Command::new(env!("CARGO_BIN_EXE_vize"));
        command
            .current_dir(project_root)
            .arg("lsp")
            .env("VIZE_TRACE_EDITOR_PREPARATION", "1");
        Self::spawn_command(command, Stdio::piped())
    }

    pub fn spawn_native(project_root: &Path, executable: &Path) -> Self {
        let mut command = Command::new(executable);
        command.current_dir(project_root).args(["--lsp", "--stdio"]);
        Self::spawn_command(command, Stdio::piped())
    }

    pub(crate) fn spawn_command(mut command: Command, stderr_target: Stdio) -> Self {
        // Loaded CI runners can take longer than the ten-second editor bound to
        // answer a type check; these tests assert results, not latency (#9012).
        if std::env::var_os("VIZE_LSP_NATIVE_DIAGNOSTIC_TIMEOUT_MS").is_none() {
            command.env("VIZE_LSP_NATIVE_DIAGNOSTIC_TIMEOUT_MS", "120000");
        }
        let mut child = command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(stderr_target)
            .spawn()
            .unwrap();
        let stdin = child.stdin.take().unwrap();
        let stdout = child.stdout.take().unwrap();
        let stderr_pipe = child.stderr.take();

        let (messages_tx, messages) = mpsc::channel();
        let stderr = Arc::new(Mutex::new(Vec::new()));
        let published_diagnostics = Arc::new(Mutex::new(Vec::new()));
        // Own the child before spawning either reader. If thread creation
        // panics, unwinding drops this partial guard and still reaps the LSP.
        let mut process = Self {
            child: Some(child),
            stdin: Some(stdin),
            messages,
            published_diagnostics: Arc::clone(&published_diagnostics),
            stdout_reader: None,
            stderr_reader: None,
            stderr: Arc::clone(&stderr),
            status: None,
            capture: None,
            passive: None,
            evidence: Evidence::default(),
            stdout_joined: None,
            stderr_joined: None,
        };
        process.capture = Capture::new(process.child.as_ref().unwrap().id(), &command);
        process.passive = Passive::new(process.child.as_ref().unwrap().id(), &command);
        if process.passive.is_some() {
            process.retain_protocol();
        }

        let capture = process.capture.clone();
        let evidence = process.evidence.clone();
        let stdout_reader = std::thread::spawn(move || {
            let mut reader = std::io::BufReader::new(stdout);
            loop {
                match read_message(&mut reader) {
                    Ok(Some(message)) => {
                        evidence.record("response", &message);
                        if let Some(capture) = &capture {
                            capture.record("response", &message);
                        }
                        if message["method"] == "textDocument/publishDiagnostics" {
                            published_diagnostics
                                .lock()
                                .unwrap_or_else(std::sync::PoisonError::into_inner)
                                .push(message.clone());
                        }
                        let _ = messages_tx.send(Ok(message));
                    }
                    // Closing the response channel still fails any pending wait;
                    // EOF before a required reply cannot become a passing session.
                    Ok(None) => break,
                    Err(error) => {
                        if let Some(capture) = &capture {
                            capture.error("stdoutError", &error);
                        }
                        let _ = messages_tx.send(Err(cstr!("LSP stdout closed: {error}")));
                        break;
                    }
                }
            }
        });
        process.stdout_reader = Some(stdout_reader);

        if let Some(stderr_pipe) = stderr_pipe {
            let stderr_buffer = Arc::clone(&stderr);
            let capture = process.capture.clone();
            let stderr_reader = std::thread::spawn(move || {
                let mut reader = std::io::BufReader::new(stderr_pipe);
                let mut buffer = Vec::new();
                if let Err(error) = reader.read_to_end(&mut buffer)
                    && let Some(capture) = &capture
                {
                    capture.error("stderrError", &error);
                }
                *stderr_buffer
                    .lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner) = buffer;
            });
            process.stderr_reader = Some(stderr_reader);
        }

        process
    }

    pub fn send(&mut self, message: Value) {
        self.evidence.record("request", &message);
        self.trace("request", &message);
        let body = cstr!("{message}");
        let result = self
            .stdin
            .as_mut()
            .ok_or_else(|| std::io::Error::new(std::io::ErrorKind::BrokenPipe, "LSP stdin closed"))
            .and_then(|stdin| {
                write!(stdin, "Content-Length: {}\r\n\r\n{}", body.len(), body)?;
                stdin.flush()
            });
        if let Err(error) = result {
            self.fail(cstr!("failed to send LSP message {message}: {error}"));
        }
    }
    pub fn recv_response(&mut self, id: i64) -> Value {
        self.recv_matching(|message| message["id"].as_i64() == Some(id))
    }

    pub fn recv_matching(&mut self, matches: impl FnMut(&Value) -> bool) -> Value {
        self.recv_matching_until(Self::message_deadline(), matches)
    }

    pub fn message_deadline() -> Instant {
        Instant::now() + MESSAGE_TIMEOUT
    }

    /// Share one transaction budget across receives separated by a notification.
    pub fn recv_matching_until(
        &mut self,
        deadline: Instant,
        mut matches: impl FnMut(&Value) -> bool,
    ) -> Value {
        let mut seen = Vec::new();
        loop {
            let now = Instant::now();
            if now >= deadline {
                self.fail(cstr!("timed out waiting for LSP message; seen: {seen:#?}"));
            }
            let remaining = deadline.saturating_duration_since(now);
            match self.messages.recv_timeout(remaining) {
                Ok(Ok(message)) => {
                    if matches(&message) {
                        return message;
                    }
                    seen.push(message);
                }
                Ok(Err(error)) => self.fail(cstr!(
                    "failed while waiting for LSP message: {error}; seen: {seen:#?}"
                )),
                Err(error) => self.fail(cstr!(
                    "timed out waiting for LSP message: {error}; seen: {seen:#?}"
                )),
            }
        }
    }

    /// Whole publication envelopes survive response matching and reader shutdown.
    pub fn published_diagnostics(&self) -> Vec<Value> {
        self.published_diagnostics
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .clone()
    }

    pub fn trace_dir(&self) -> Option<&Path> {
        self.capture.as_ref().map(Capture::root)
    }

    fn trace(&self, direction: &str, message: &Value) {
        if let Some(capture) = &self.capture {
            capture.record(direction, message);
        }
    }

    /// Wait for the server to terminate without closing its stdin. This models
    /// editor clients, which keep the pipe alive while waiting for the LSP
    /// `exit` notification to end the child process.
    pub fn wait_for_exit(&mut self) -> ExitStatus {
        assert!(
            self.stdin.is_some(),
            "LSP stdin must remain open while waiting for process exit"
        );
        self.poll_exit()
    }

    /// End the stock native transport after its successful shutdown response.
    pub fn wait_for_transport_eof(&mut self) -> ExitStatus {
        assert!(self.stdin.take().is_some(), "LSP stdin already closed");
        self.poll_exit()
    }

    fn poll_exit(&mut self) -> ExitStatus {
        let deadline = Instant::now() + PROCESS_EXIT_TIMEOUT;
        loop {
            let status = self
                .child
                .as_mut()
                .expect("LSP child is unavailable")
                .try_wait()
                .unwrap_or_else(|error| self.fail(cstr!("failed to poll LSP process: {error}")));
            if let Some(status) = status {
                self.status = Some(status);
                self.finish_readers();
                assert_eq!(self.stdout_joined, Some(true), "stdout reader panicked");
                assert_ne!(self.stderr_joined, Some(false), "stderr reader panicked");
                return status;
            }
            if Instant::now() >= deadline {
                if self.passive.is_some() {
                    let evidence = self.terminal_evidence();
                    self.passive.as_mut().unwrap().record_exit_deadline(
                        self.child.as_ref().unwrap().id(),
                        PROCESS_EXIT_TIMEOUT,
                        self.stdin.is_some(),
                        evidence,
                    );
                }
                let transport = if self.stdin.is_some() {
                    " while stdin remained open"
                } else {
                    " after stdin EOF"
                };
                self.fail(cstr!(
                    "LSP process did not exit within {PROCESS_EXIT_TIMEOUT:?}{transport}"
                ));
            }
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    pub fn fail(&mut self, message: CompactString) -> ! {
        self.shutdown();
        let stderr = self
            .stderr
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let stderr = String::from_utf8_lossy(&stderr);
        panic!(
            "{message}\nLSP process status: {:?}\nLSP stderr:\n{stderr}",
            self.status
        );
    }

    pub(crate) fn shutdown(&mut self) {
        self.stdin.take();
        if let Some(mut child) = self.child.take() {
            let _ = child.kill();
            self.status = child.wait().ok().or(self.status);
        }
        self.finish_readers();
    }

    fn finish_readers(&mut self) {
        if let Some(reader) = self.stdout_reader.take() {
            self.stdout_joined = Some(reader.join().is_ok());
        }
        if let Some(reader) = self.stderr_reader.take() {
            self.stderr_joined = Some(reader.join().is_ok());
        }
        if let Some(capture) = &self.capture {
            let stderr = self
                .stderr
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            capture.terminal(self.status, &stderr, self.stdout_joined, self.stderr_joined);
        }
    }
}

impl Drop for LspProcess {
    fn drop(&mut self) {
        self.shutdown();
        if let Some(passive) = self.passive.take()
            && passive.retains_terminal()
        {
            passive.persist_reporting_error(self.terminal_evidence());
        }
    }
}

pub fn file_uri(path: &Path) -> CompactString {
    let path = canonicalize_non_verbatim(path);
    let path = path.to_string_lossy().replace('\\', "/");
    let prefix = if path.starts_with('/') {
        "file://"
    } else {
        "file:///"
    };
    cstr!("{prefix}{}", percent_encode_path(&path))
}

fn percent_encode_path(path: &str) -> CompactString {
    let mut encoded = CompactString::with_capacity(path.len());
    for byte in path.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' | b'/' | b':' => {
                encoded.push(byte as char)
            }
            _ => {
                const HEX: &[u8; 16] = b"0123456789ABCDEF";
                encoded.push('%');
                encoded.push(HEX[(byte >> 4) as usize] as char);
                encoded.push(HEX[(byte & 0x0f) as usize] as char);
            }
        }
    }
    encoded
}

pub(crate) mod process_state;
