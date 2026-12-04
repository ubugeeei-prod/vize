//! Own late direct children without extending a caller's cleanup deadline.
use std::{
    io,
    process::Child,
    sync::{Condvar, Mutex, OnceLock},
    thread,
    time::Duration,
};

static CHILDREN: Mutex<Vec<Child>> = Mutex::new(Vec::new());
static WAKE: Condvar = Condvar::new();
static STARTED: OnceLock<io::Result<()>> = OnceLock::new();

pub(super) fn ensure() -> Result<(), &'static io::Error> {
    STARTED
        .get_or_init(|| {
            thread::Builder::new()
                .name("vize-upstream-reaper".into())
                .spawn(reap)
                .map(drop)
        })
        .as_ref()
        .map(|()| ())
}

pub(super) fn submit(child: Child) {
    let mut children = CHILDREN.lock().unwrap_or_else(|error| error.into_inner());
    children.push(child);
    WAKE.notify_one();
}

fn reap() {
    loop {
        let mut children = CHILDREN.lock().unwrap_or_else(|error| error.into_inner());
        while children.is_empty() {
            children = WAKE
                .wait(children)
                .unwrap_or_else(|error| error.into_inner());
        }
        children.retain_mut(|child| match child.try_wait() {
            Ok(Some(_)) => false,
            // ECHILD means another waiter already reaped this direct child.
            Err(error) if error.raw_os_error() == Some(libc::ECHILD) => false,
            Ok(None) | Err(_) => true,
        });
        drop(
            WAKE.wait_timeout(children, Duration::from_millis(25))
                .unwrap_or_else(|error| error.into_inner()),
        );
    }
}
