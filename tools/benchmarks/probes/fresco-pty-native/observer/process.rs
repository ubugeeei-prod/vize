use super::Result;
use nix::{
    errno::Errno,
    sys::wait::{WaitStatus, waitpid},
    unistd::Pid,
};
use rustix::{
    event::{PollFd, PollFlags, Timespec, poll},
    fd::OwnedFd,
    process::{PidfdFlags, Signal, pidfd_open, pidfd_send_signal},
};
use std::{
    process::Child,
    time::{Duration, Instant},
};

pub(super) struct OwnedChild {
    pub(super) child: Child,
    pub(super) raw_pid: i32,
    pidfd: Option<OwnedFd>,
    reaped: bool,
}
pub(super) struct Completion {
    pub(super) status: WaitStatus,
    pub(super) timed_out: bool,
    pub(super) cancelled: bool,
}
impl OwnedChild {
    pub(super) fn new(child: Child) -> Self {
        let raw_pid = i32::try_from(child.id()).expect("native Linux PID fits i32");
        Self {
            child,
            raw_pid,
            pidfd: None,
            reaped: false,
        }
    }
    fn exact_wait(&mut self) -> Result<WaitStatus> {
        let status = loop {
            match waitpid(Pid::from_raw(self.raw_pid), None) {
                Err(Errno::EINTR) => continue,
                result => break result?,
            }
        };
        self.reaped = true;
        Ok(status)
    }
    pub(super) fn run(&mut self) -> Result<Completion> {
        let pid =
            rustix::process::Pid::from_raw(self.raw_pid).ok_or("positive native child PID")?;
        self.pidfd = Some(pidfd_open(pid, PidfdFlags::empty())?);
        let fd = self.pidfd.as_ref().ok_or("owned pidfd")?;
        let input = std::io::stdin();
        let deadline = Instant::now() + Duration::from_secs(120);
        let (timed_out, cancelled) = loop {
            let remaining = deadline.saturating_duration_since(Instant::now());
            let timeout = Timespec {
                tv_sec: i64::try_from(remaining.as_secs())?,
                tv_nsec: i64::from(remaining.subsec_nanos()),
            };
            let mut fds = [
                PollFd::new(fd, PollFlags::IN),
                PollFd::new(&input, PollFlags::IN),
            ];
            match poll(&mut fds, Some(&timeout)) {
                Ok(0) => break (true, false),
                Ok(_) => {
                    if !fds[1].revents().is_empty() {
                        break (false, true);
                    }
                    if fds[0].revents().contains(PollFlags::IN) {
                        break (false, false);
                    }
                    return Err("unexpected pidfd poll result".into());
                }
                Err(rustix::io::Errno::INTR) => continue,
                Err(error) => return Err(error.into()),
            }
        };
        if timed_out || cancelled {
            pidfd_send_signal(fd, Signal::KILL)?;
        }
        Ok(Completion {
            status: self.exact_wait()?,
            timed_out,
            cancelled,
        })
    }
    pub(super) fn cleanup(&mut self) -> Result<Option<WaitStatus>> {
        if self.reaped {
            return Ok(None);
        }
        if let Some(fd) = &self.pidfd {
            match pidfd_send_signal(fd, Signal::KILL) {
                Ok(()) | Err(rustix::io::Errno::SRCH) => {}
                Err(error) => return Err(error.into()),
            }
        } else {
            self.child.kill()?;
        }
        self.exact_wait().map(Some)
    }
}
impl Drop for OwnedChild {
    fn drop(&mut self) {
        let _ = self.cleanup();
    }
}
