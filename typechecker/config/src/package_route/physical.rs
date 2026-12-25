//! Physical spellings and file kinds answered from directory listings.
//!
//! `realpath` on macOS asks the filesystem for the stored name of every
//! component (`getattrlist` per level), so a package source deep in a pnpm
//! store costs a dozen calls per path. A component that its parent lists
//! under this exact spelling, as a file or directory rather than a link, has
//! the stored name and no redirection: its physical spelling is its parent's
//! with that name appended. Everything else still goes to `realpath`.

use std::ffi::OsStr;
use std::fs::DirEntry;
use std::path::{Path, PathBuf};

use super::{DirectoryListing, PackagePathCache};

/// What a listing saw an entry as, from the entry itself (`d_type`).
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(super) enum ListedKind {
    File,
    Dir,
    /// A link, another kind, or a kind the entry could not report.
    Other,
}

impl ListedKind {
    pub(super) fn of(entry: &DirEntry) -> Self {
        match entry.file_type() {
            Ok(kind) if kind.is_file() => Self::File,
            Ok(kind) if kind.is_dir() => Self::Dir,
            _ => Self::Other,
        }
    }
}

impl DirectoryListing {
    /// The kind listed under exactly this spelling.
    pub(super) fn kind(&self, name: &OsStr) -> Option<ListedKind> {
        self.names.get(name).copied()
    }
}

impl PackagePathCache {
    /// How `path`'s parent lists its last component, if it does under this
    /// exact spelling. `.`, `..`, repeated and trailing separators, and
    /// Windows paths are left to the filesystem.
    pub(super) fn listed_kind(&mut self, path: &Path) -> Option<ListedKind> {
        if cfg!(windows) || !is_normal_spelling(path) {
            return None;
        }
        let name = path.file_name()?;
        let parent = path.parent()?;
        self.listing(parent)?.kind(name)
    }

    /// `path`'s physical spelling from its parent's, without `realpath` for
    /// `path` itself; `None` sends `path` to `realpath`. Only absolute,
    /// plainly spelled paths qualify (see [`Self::listed_kind`]).
    pub(super) fn derive_physical(&mut self, path: &Path) -> Option<PathBuf> {
        if !path.is_absolute() {
            return None;
        }
        match self.listed_kind(path)? {
            ListedKind::File | ListedKind::Dir => {}
            ListedKind::Other => return None,
        }
        let name = path.file_name()?;
        let parent = path.parent()?;
        Some(self.canonicalize(parent).join(name))
    }
}

/// Whether `path` names its last component plainly: no empty segment (a
/// repeated or trailing separator) and no `.` or `..` segment, so `parent`
/// and `file_name` mean what the filesystem would resolve.
fn is_normal_spelling(path: &Path) -> bool {
    let bytes = path.as_os_str().as_encoded_bytes();
    let body = bytes.strip_prefix(b"/").unwrap_or(bytes);
    !body.is_empty()
        && body
            .split(|&byte| byte == b'/')
            .all(|segment| !matches!(segment, b"" | b"." | b".."))
}
