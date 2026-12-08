//! Exact missing-path stamps from already-admitted directory listings.

use std::path::{Path, PathBuf};

use super::{InputStamp, InputStampCache};

impl InputStampCache {
    /// [`Self::capture`] for a path a directory listing already proves
    /// missing, without the `lstat` that would only fail.
    pub(super) fn capture_missing(&mut self, path: &Path) -> InputStamp {
        if let Some(stamp) = self.snapshots.get(path) {
            return stamp.clone();
        }
        let stamp = InputStamp::missing(path.to_path_buf());
        self.snapshots.insert(path.to_path_buf(), stamp.clone());
        stamp
    }
}

impl InputStamp {
    /// What [`Self::capture`] records for a path that does not exist: no
    /// metadata, so no kind, digest, identity or link target either.
    pub(super) fn missing(path: PathBuf) -> Self {
        Self {
            path,
            modified: None,
            len: None,
            kind: None,
            content_digest: None,
            installed_identity: None,
            symlink_target: None,
            source_content: false,
            settled: None,
        }
    }
}
