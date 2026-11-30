//! Sessions this process created, so a stopping server can remove the idle ones.
//!
//! A session's directory goes when its owner drops, but a worker thread can
//! still hold the owner when the process exits, or be removing it right then.
//! Owners remove their directory while holding this registry, so a stopping
//! server first waits for those removals. Once shutdown has cleared a session,
//! only its lifetime lock remains, and that is safe to remove at exit.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

use super::LIFETIME_LOCK;

static OWNED: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

pub(super) fn register(directory: &Path) {
    owned().push(directory.to_path_buf());
}

/// Keep the returned guard until the directory is removed or kept.
pub(super) fn unregister(directory: &Path) -> MutexGuard<'static, Vec<PathBuf>> {
    let mut owned = owned();
    owned.retain(|owned| owned != directory);
    owned
}

fn owned() -> MutexGuard<'static, Vec<PathBuf>> {
    OWNED.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Remove this process's sessions below `base` that hold nothing but their
/// lifetime lock. A session with files in it, or one kept after a failed
/// native shutdown, stays for its owner or the next start's sweep.
pub(super) fn retire_idle_in(base: &Path) {
    owned().retain(|directory| {
        if !directory.starts_with(base) || !is_idle(directory) {
            return true;
        }
        // The lock is ours; a later drop of the owner finds nothing to remove.
        let _ = std::fs::remove_file(directory.join(LIFETIME_LOCK));
        std::fs::remove_dir(directory).is_err()
    });
}

fn is_idle(directory: &Path) -> bool {
    let Ok(entries) = std::fs::read_dir(directory) else {
        return false;
    };
    let mut lock = false;
    for entry in entries {
        let Ok(entry) = entry else {
            return false;
        };
        let name = entry.file_name();
        if name != LIFETIME_LOCK {
            return false;
        }
        lock = true;
    }
    lock
}
