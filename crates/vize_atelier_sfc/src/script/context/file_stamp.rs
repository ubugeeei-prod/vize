//! What a write, truncation or rename changes about a file, read without
//! opening its contents.
//!
//! A stamp is the file's identity (device or volume, and inode or file id),
//! its size, and its modification and change times. Every write, truncation or
//! rename onto the path changes the identity, the size, or the times. The
//! system sets the change time from its clock at each change, and a program
//! cannot set it back on Unix.
//!
//! An equal stamp means equal text only when no later change can land in the
//! same timestamp tick as the one recorded. That holds when both times were at
//! least [`SETTLED`] older than the read the text came from: any later change
//! gets a later time, even on coarse clocks. A stamp whose times are younger
//! is not kept, so that file is read again.
//!
//! A file whose change time the platform does not report has no stamp, and
//! its text is read every time. A stamp is never made from the modification
//! time alone, which a program can set back.

use std::path::Path;
use std::time::{Duration, SystemTime};

/// How long both file times must predate a read before its stamp is kept.
pub(super) const SETTLED: Duration = Duration::from_secs(2);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct FileStamp {
    device: u64,
    file: u128,
    size: u64,
    /// Nanoseconds since the Unix epoch.
    modified: i128,
    /// Nanoseconds since the Unix epoch.
    changed: i128,
}

impl FileStamp {
    /// The stamp of `path` as it is now, following links as a read does.
    pub(super) fn probe(path: &Path) -> Option<Self> {
        platform::probe(path)
    }

    /// The stamp of the file `file` has open, taken before its text is read.
    pub(super) fn of_open(file: &std::fs::File) -> Option<Self> {
        platform::of_open(file)
    }

    /// Both times at least `margin` before `read_at`.
    pub(super) fn settled(&self, read_at: SystemTime, margin: Duration) -> bool {
        let Ok(since_epoch) = read_at.duration_since(SystemTime::UNIX_EPOCH) else {
            return false;
        };
        let Some(limit) = since_epoch
            .checked_sub(margin)
            .and_then(|limit| i128::try_from(limit.as_nanos()).ok())
        else {
            return false;
        };
        self.modified <= limit && self.changed <= limit
    }
}

#[cfg(unix)]
mod platform {
    use std::os::unix::fs::MetadataExt;
    use std::path::Path;

    use super::FileStamp;

    fn nanos(seconds: i64, nanos: i64) -> i128 {
        i128::from(seconds) * 1_000_000_000 + i128::from(nanos)
    }

    fn of_metadata(metadata: &std::fs::Metadata) -> FileStamp {
        FileStamp {
            device: metadata.dev(),
            file: u128::from(metadata.ino()),
            size: metadata.size(),
            modified: nanos(metadata.mtime(), metadata.mtime_nsec()),
            changed: nanos(metadata.ctime(), metadata.ctime_nsec()),
        }
    }

    pub(super) fn probe(path: &Path) -> Option<FileStamp> {
        std::fs::metadata(path)
            .ok()
            .map(|metadata| of_metadata(&metadata))
    }

    pub(super) fn of_open(file: &std::fs::File) -> Option<FileStamp> {
        file.metadata().ok().map(|metadata| of_metadata(&metadata))
    }
}

#[cfg(windows)]
mod platform;

#[cfg(not(any(unix, windows)))]
mod platform {
    use std::path::Path;

    use super::FileStamp;

    pub(super) fn probe(_path: &Path) -> Option<FileStamp> {
        None
    }

    pub(super) fn of_open(_file: &std::fs::File) -> Option<FileStamp> {
        None
    }
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, SystemTime};

    use super::FileStamp;

    #[test]
    fn a_stamp_settles_only_when_both_times_are_old_enough() {
        let second = 1_000_000_000_i128;
        let stamp = |modified: i128, changed: i128| FileStamp {
            device: 1,
            file: 2,
            size: 3,
            modified: modified * second,
            changed: changed * second,
        };
        let read_at = SystemTime::UNIX_EPOCH + Duration::from_secs(100);
        let margin = Duration::from_secs(2);
        assert!(stamp(90, 98).settled(read_at, margin));
        assert!(!stamp(90, 99).settled(read_at, margin));
        assert!(!stamp(99, 90).settled(read_at, margin));
        assert!(!stamp(101, 90).settled(read_at, margin));
    }

    #[test]
    fn a_file_on_disk_has_a_stamp_that_follows_its_writes() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("types.ts");
        std::fs::write(&path, "export type A = 1;\n").unwrap();
        let Some(first) = FileStamp::probe(&path) else {
            // A platform without change times has no stamps.
            return;
        };
        let opened = FileStamp::of_open(&std::fs::File::open(&path).unwrap());
        assert_eq!(opened, Some(first));
        std::thread::sleep(Duration::from_millis(20));
        std::fs::write(&path, "export type A = 2;\n").unwrap();
        assert_ne!(FileStamp::probe(&path), Some(first));
        assert_eq!(FileStamp::probe(&dir.path().join("missing.ts")), None);
    }
}
