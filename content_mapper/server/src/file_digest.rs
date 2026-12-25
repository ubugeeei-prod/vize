//! Digests of installed SDK files, shared by every project a mapper opens.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock, PoisonError};

use sha2::{Digest, Sha256};
use vize_shared_lib::FxHashMap;

/// A file's SHA-256 digest. Every project of a workspace qualifies the same
/// installed SDK, so a digest is reused while the file's identity, size and
/// modification and change times stay the same; any write changes the change
/// time. A digest read while the file changed, or of a file changed within
/// the last [`SETTLE`], is returned but not kept.
pub(super) fn file_digest(path: &Path) -> Option<[u8; 32]> {
    static DIGESTS: OnceLock<Mutex<Digests>> = OnceLock::new();
    let digests = DIGESTS.get_or_init(Mutex::default);
    let stamp = FileStamp::of(path)?;
    if let Some((cached, digest)) = digests
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .get(path)
        && *cached == stamp
    {
        return Some(*digest);
    }
    let digest: [u8; 32] = Sha256::digest(std::fs::read(path).ok()?).into();
    if FileStamp::of(path) == Some(stamp) && stamp.settled() {
        digests
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(path.to_path_buf(), (stamp, digest));
    }
    Some(digest)
}

type Digests = FxHashMap<PathBuf, (FileStamp, [u8; 32])>;

#[derive(Clone, Copy, PartialEq, Eq)]
struct FileStamp {
    len: u64,
    modified: Option<std::time::SystemTime>,
    /// The change time where the platform has one, else the modification
    /// time. Unlike the modification time it cannot be set back.
    changed: Option<std::time::SystemTime>,
    #[cfg(unix)]
    identity: (u64, u64),
}

/// A file changed this recently may change again within its timestamps'
/// granularity (a kernel tick on Linux) without changing them, so its digest
/// is not kept.
const SETTLE: std::time::Duration = std::time::Duration::from_secs(2);

impl FileStamp {
    fn settled(&self) -> bool {
        self.changed
            .and_then(|changed| changed.elapsed().ok())
            .is_some_and(|age| age >= SETTLE)
    }

    fn of(path: &Path) -> Option<Self> {
        let metadata = std::fs::metadata(path).ok()?;
        let modified = metadata.modified().ok();
        #[cfg(unix)]
        let (changed, identity) = {
            use std::os::unix::fs::MetadataExt;
            let changed = u64::try_from(metadata.ctime())
                .ok()
                .zip(u32::try_from(metadata.ctime_nsec()).ok())
                .map(|(seconds, nanos)| {
                    std::time::UNIX_EPOCH + std::time::Duration::new(seconds, nanos)
                });
            (changed, (metadata.dev(), metadata.ino()))
        };
        #[cfg(not(unix))]
        let changed = modified;
        Some(Self {
            len: metadata.len(),
            modified,
            changed,
            #[cfg(unix)]
            identity,
        })
    }
}

#[cfg(test)]
mod tests {
    use sha2::{Digest, Sha256};

    use super::file_digest;

    #[test]
    fn a_rewritten_file_is_digested_again() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("helpers.d.ts");
        assert_eq!(file_digest(&path), None);
        for contents in [
            "export type A = 1;\n",
            "export type B = 2;\n",
            "export type A = 1;\n",
        ] {
            // Same length every time: only the change time tells them apart.
            std::fs::write(&path, contents).unwrap();
            let expected: [u8; 32] = Sha256::digest(contents).into();
            assert_eq!(file_digest(&path), Some(expected));
            assert_eq!(file_digest(&path), Some(expected));
        }
        std::fs::remove_file(&path).unwrap();
        assert_eq!(file_digest(&path), None);
    }

    #[test]
    fn a_settled_file_rewritten_under_the_same_size_and_mtime_is_digested_again() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("virtual-ts.d.ts");
        let settled = std::time::SystemTime::now() - std::time::Duration::from_secs(60);
        for contents in ["export type A = 1;\n", "export type B = 2;\n"] {
            std::fs::write(&path, contents).unwrap();
            std::fs::File::options()
                .write(true)
                .open(&path)
                .unwrap()
                .set_modified(settled)
                .unwrap();
            let expected: [u8; 32] = Sha256::digest(contents).into();
            assert_eq!(file_digest(&path), Some(expected));
            assert_eq!(file_digest(&path), Some(expected));
        }
    }
}
