//! The Node.js process that loads Tailwind's design system.
//!
//! One process serves every entry for the lifetime of the linter process. It
//! runs [`SCRIPT`] from memory and answers one JSON line per request.

use serde_json::Value;
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{Receiver, RecvTimeoutError, channel};
use std::time::Duration;
use vize_carton::js_runtime::JsRuntime;
use vize_shared_lib::String;

const SCRIPT: &str = include_str!("worker.js");

/// Long enough for a cold design system and Tailwind's canonical tables.
const ANSWER_TIMEOUT: Duration = Duration::from_secs(120);

pub(super) struct Worker {
    child: Child,
    stdin: ChildStdin,
    lines: Receiver<String>,
    next_id: u64,
}

impl Worker {
    /// Start the worker, or say why Node.js is not available.
    pub(super) fn spawn() -> Result<Self, String> {
        let mut command = runtime_command().ok_or_else(|| {
            String::from("Node.js or Bun was not found; install one or set VIZE_NODE to its path")
        })?;
        let mut child = command
            .args(["--input-type=module", "-e", SCRIPT])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|error| vize_shared_lib::cstr!("Node.js could not start: {error}"))?;
        let (Some(stdin), Some(stdout)) = (child.stdin.take(), child.stdout.take()) else {
            let _ = child.kill();
            return Err("Node.js could not start".into());
        };
        let (sender, lines) = channel();
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines() {
                let Ok(line) = line else { break };
                if sender.send(String::from(line.as_str())).is_err() {
                    break;
                }
            }
        });
        Ok(Self {
            child,
            stdin,
            lines,
            next_id: 0,
        })
    }

    /// Send `request` (an object without `id`) and wait for its answer.
    pub(super) fn ask(&mut self, mut request: Value) -> Result<Value, String> {
        self.next_id += 1;
        let id = self.next_id;
        if let Value::Object(object) = &mut request {
            object.insert("id".into(), Value::from(id));
        }
        let mut line = serde_json::to_vec(&request)
            .map_err(|error| vize_shared_lib::cstr!("cannot encode a Tailwind request: {error}"))?;
        line.push(b'\n');
        self.stdin
            .write_all(&line)
            .and_then(|()| self.stdin.flush())
            .map_err(|_| String::from("the Tailwind worker stopped"))?;
        loop {
            let answer = match self.lines.recv_timeout(ANSWER_TIMEOUT) {
                Ok(answer) => answer,
                Err(RecvTimeoutError::Timeout) => {
                    return Err("the Tailwind worker did not answer in time".into());
                }
                Err(RecvTimeoutError::Disconnected) => {
                    return Err("the Tailwind worker stopped".into());
                }
            };
            let Ok(value) = serde_json::from_str::<Value>(&answer) else {
                continue;
            };
            if value.get("id").and_then(Value::as_u64) == Some(id) {
                return Ok(value);
            }
        }
    }
}

impl Drop for Worker {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// `VIZE_NODE`, or the runtime on `PATH`.
fn runtime_command() -> Option<Command> {
    if let Some(path) = std::env::var_os("VIZE_NODE").filter(|path| !path.is_empty()) {
        return Some(Command::new(path));
    }
    JsRuntime::find().map(|runtime| runtime.command())
}
