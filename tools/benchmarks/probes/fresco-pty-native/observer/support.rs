use super::Result;
use nix::{errno::Errno, sys::termios::tcgetattr};
use rustix::fd::OwnedFd;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{self, Read, Write},
    path::Path,
    sync::mpsc::{self, Receiver},
    thread::{self, JoinHandle},
    time::Duration,
};

pub(super) fn sha_file(path: &Path) -> Result<String> {
    let mut file = File::open(path)?;
    let mut digest = Sha256::new();
    let mut buffer = [0u8; 65536];
    loop {
        let bytes = file.read(&mut buffer)?;
        if bytes == 0 {
            return Ok(digest
                .finalize()
                .iter()
                .map(|byte| format!("{byte:02x}"))
                .collect());
        }
        digest.update(&buffer[..bytes]);
    }
}
pub(super) fn write_json(path: &Path, value: &Value) -> Result<()> {
    fs::write(path, format!("{}\n", serde_json::to_string_pretty(value)?))?;
    Ok(())
}
pub(super) fn attrs(fd: &OwnedFd) -> Result<Value> {
    // Preserve untouched native bytes. Nix exposes truncated flag wrappers;
    // converting this query result before any accessor retains its inner ABI.
    let value: nix::libc::termios = tcgetattr(fd)?.into();
    Ok(json!({"input": value.c_iflag, "output": value.c_oflag,
        "control": value.c_cflag, "local": value.c_lflag, "line": value.c_line,
        "characters": value.c_cc.to_vec(),
        "input_speed": value.c_ispeed, "output_speed": value.c_ospeed}))
}
pub(super) struct Reader {
    result: Receiver<io::Result<u64>>,
    thread: JoinHandle<()>,
}
impl Reader {
    pub(super) fn finish(self) -> std::result::Result<u64, String> {
        // An exited target has closed its stdio. Foreign inherited holders and
        // failed I/O must yield failed receipts rather than an infinite wait.
        let result = self
            .result
            .recv_timeout(Duration::from_secs(5))
            .map_err(|error| format!("reader did not complete: {error}"))?;
        self.thread
            .join()
            .map_err(|_| "reader panicked".to_owned())?;
        result.map_err(|error| error.to_string())
    }
}
pub(super) fn drain(mut stream: impl Read + Send + 'static, path: &Path, pty: bool) -> Reader {
    let path = path.to_owned();
    let (send, result) = mpsc::channel();
    let thread = thread::spawn(move || {
        let run = || -> io::Result<u64> {
            let mut out = File::create(path)?;
            let mut buf = [0u8; 65536];
            let mut bytes = 0;
            loop {
                match stream.read(&mut buf) {
                    Ok(0) => return Ok(bytes),
                    Ok(size) => {
                        out.write_all(&buf[..size])?;
                        bytes += size as u64;
                    }
                    Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
                    Err(error) if pty && error.raw_os_error() == Some(Errno::EIO as i32) => {
                        return Ok(bytes);
                    }
                    Err(error) => return Err(error),
                }
            }
        };
        let _ = send.send(run());
    });
    Reader { result, thread }
}
