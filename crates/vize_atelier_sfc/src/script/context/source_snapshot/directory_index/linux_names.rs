//! Borrow libc entry names, then keep regular names in one shared byte pool.
use std::borrow::Borrow;
use std::ffi::{CStr, CString, OsStr};
use std::fmt;
use std::hash::{Hash, Hasher};
use std::mem::MaybeUninit;
use std::os::unix::ffi::OsStrExt;
use std::path::Path;
use std::sync::Arc;

use vize_carton::FxHashSet;

/// Each key borrows its exact Unix bytes from the same immutable allocation.
/// Owning the pool makes both borrowed lookup and concurrent reads safe.
pub(super) struct DirectoryName {
    bytes: Arc<[u8]>,
    start: u32,
    end: u32,
}
impl DirectoryName {
    fn name(&self) -> &OsStr {
        OsStr::from_bytes(&self.bytes[self.start as usize..self.end as usize])
    }
}
impl Borrow<OsStr> for DirectoryName {
    fn borrow(&self) -> &OsStr {
        self.name()
    }
}
impl Hash for DirectoryName {
    fn hash<H: Hasher>(&self, state: &mut H) {
        self.name().hash(state);
    }
}
impl PartialEq for DirectoryName {
    fn eq(&self, other: &Self) -> bool {
        self.name() == other.name()
    }
}
impl Eq for DirectoryName {}
impl fmt::Debug for DirectoryName {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        fmt::Debug::fmt(self.name(), formatter)
    }
}

struct Directory(*mut libc::DIR);
impl Drop for Directory {
    fn drop(&mut self) {
        // SAFETY: only a successful opendir constructs this guard. It owns
        // the stream exclusively and closes it exactly once on every exit.
        unsafe { libc::closedir(self.0) };
    }
}

fn regular(directory: &Directory, name: &CStr, kind: u8) -> Option<bool> {
    if kind != libc::DT_UNKNOWN {
        return Some(kind == libc::DT_REG);
    }
    let mut metadata = MaybeUninit::<libc::stat>::zeroed();
    // SAFETY: the guard keeps this private stream and its fd open. readdir's
    // name is NUL-terminated and remains live until the next stream read.
    // The writable stat is initialized only after fstatat reports success.
    let result = unsafe {
        libc::fstatat(
            libc::dirfd(directory.0),
            name.as_ptr(),
            metadata.as_mut_ptr(),
            libc::AT_SYMLINK_NOFOLLOW,
        )
    };
    if result != 0 {
        return None;
    }
    // SAFETY: the zeroed stat has valid integer fields and fstatat succeeded.
    let mode = unsafe { metadata.assume_init() }.st_mode;
    Some(mode & libc::S_IFMT == libc::S_IFREG)
}

pub(super) fn list(path: &Path) -> Option<FxHashSet<DirectoryName>> {
    let path = CString::new(path.as_os_str().as_bytes()).ok()?;
    // SAFETY: the C string lives across this call. A non-null result becomes
    // the exclusively owned guard; it is never shared with another reader.
    let raw = unsafe { libc::opendir(path.as_ptr()) };
    if raw.is_null() {
        return None;
    }
    let directory = Directory(raw);
    let mut bytes = Vec::new();
    let mut entries = 0;
    let mut files = 0;
    loop {
        // SAFETY: errno is this thread's TLS slot. This stream is open and
        // exclusively owned; its entry remains valid until the next read.
        let entry = unsafe {
            *libc::__errno_location() = 0;
            libc::readdir(directory.0)
        };
        if entry.is_null() {
            // SAFETY: read the current thread's errno immediately after EOF.
            if unsafe { *libc::__errno_location() } != 0 {
                return None;
            }
            break;
        }
        // SAFETY: readdir returned a live dirent with a NUL-terminated name.
        // Both borrows are consumed before this loop calls readdir again.
        let (name, kind) = unsafe { (CStr::from_ptr((*entry).d_name.as_ptr()), (*entry).d_type) };
        let name_bytes = name.to_bytes();
        if name_bytes == b"." || name_bytes == b".." {
            continue;
        }
        if entries >= super::MAX_INDEXED_ENTRIES || name_bytes.is_empty() {
            return None;
        }
        entries += 1;
        if regular(&directory, name, kind)? {
            let size = bytes.len().checked_add(name_bytes.len())?.checked_add(1)?;
            if size > u32::MAX as usize {
                return None;
            }
            bytes.extend_from_slice(name_bytes);
            bytes.push(0);
            files += 1;
        }
    }
    drop(directory);
    let mut index = FxHashSet::with_capacity_and_hasher(files, Default::default());
    if files == 0 {
        return Some(index);
    }
    let bytes: Arc<[u8]> = Arc::from(bytes);
    let mut start = 0;
    for name in bytes.split(|byte| *byte == 0) {
        if name.is_empty() {
            break;
        }
        let end = start + name.len();
        index.insert(DirectoryName {
            bytes: Arc::clone(&bytes),
            start: u32::try_from(start).ok()?,
            end: u32::try_from(end).ok()?,
        });
        start = end + 1;
    }
    Some(index)
}

#[cfg(test)]
mod tests;
