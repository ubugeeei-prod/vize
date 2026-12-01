//! Parsed module summaries, kept across compiles by the bytes they came from.

#![expect(
    clippy::disallowed_types,
    reason = "a parsed summary is shared by the module graphs of parallel workers"
)]

use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock, RwLock};
use std::time::{Duration, SystemTime};

use sha2::{Digest, Sha256};
use vize_carton::{FxHashMap, String};

use super::super::file_stamp::{FileStamp, SETTLED};
use super::work::{Step, count};
use super::{FileTypeSummary, file_summary_from_source};

/// One transient read. Changed bytes and their digest move to the parser together.
pub(super) struct FileTypeSource {
    pub(super) text: String,
    pub(super) fingerprint: [u8; 32],
    /// The file's stamp when the read began, kept only once both of its times
    /// are settled (see `file_stamp.rs`).
    pub(super) stamp: Option<FileStamp>,
}

impl FileTypeSource {
    #[cfg(test)]
    pub(super) fn read(path: &Path) -> Option<Self> {
        Self::read_settled(path, SETTLED)
    }

    fn read_settled(path: &Path, margin: Duration) -> Option<Self> {
        count(Step::SourceRead, 1);
        let read_at = SystemTime::now();
        let mut file = std::fs::File::open(path).ok()?;
        // Taken before the text: a write that lands during the read changes
        // the stamp a later probe sees, so that probe reads again.
        let stamp = FileStamp::of_open(&file).filter(|stamp| stamp.settled(read_at, margin));
        let text = std::io::read_to_string(&mut file).ok()?;
        let fingerprint = Sha256::digest(text.as_bytes()).into();
        Some(Self {
            text: text.into(),
            fingerprint,
            stamp,
        })
    }
}

/// A parsed summary and a strong source digest, without retaining the whole file.
struct CachedFileSummary {
    fingerprint: [u8; 32],
    /// The settled stamp of the file the summary was parsed from.
    stamp: Option<FileStamp>,
    summary: Arc<FileTypeSummary>,
}

/// Summaries by path, reused only for the bytes they were parsed from.
///
/// Metadata alone cannot prove that a same-length edit within a timestamp
/// tick is unchanged, so a load reads and digests the file, and the cache
/// spares it the parse. A file whose stamp was settled when it was read is
/// different: any later change moves its stamp, so a load whose probe finds
/// that same stamp reuses the summary without opening the text (an editor or
/// generator rewriting it is still seen: see `file_stamp.rs`).
static FILE_TYPE_CACHE: LazyLock<RwLock<FxHashMap<PathBuf, CachedFileSummary>>> =
    LazyLock::new(|| RwLock::new(FxHashMap::default()));

/// Read `path` and summarize it. The cache lock covers the lookup and the
/// swap of a finished entry, never the read, the digest or the parse, so a
/// worker reading one file does not hold up workers reading others.
pub(super) fn load(path: &Path) -> Option<Arc<FileTypeSummary>> {
    load_settled(path, SETTLED)
}

/// [`load`], keeping stamps whose times are `margin` older than the read.
pub(super) fn load_settled(path: &Path, margin: Duration) -> Option<Arc<FileTypeSummary>> {
    count(Step::SharedLock, 1);
    let known = FILE_TYPE_CACHE.read().ok().and_then(|cache| {
        let entry = cache.get(path)?;
        Some((entry.stamp, entry.fingerprint, Arc::clone(&entry.summary)))
    });
    if let Some((Some(stamp), _, summary)) = &known
        && FileStamp::probe(path) == Some(*stamp)
    {
        return Some(Arc::clone(summary));
    }
    let source = FileTypeSource::read_settled(path, margin)?;
    if let Some((stamp, fingerprint, summary)) = known
        && fingerprint == source.fingerprint
    {
        if source.stamp.is_some() && source.stamp != stamp {
            keep_stamp(path, fingerprint, source.stamp);
        }
        return Some(summary);
    }
    let summary = Arc::new(file_summary_from_source(path, &source.text));
    count(Step::SharedLock, 1);
    if let Ok(mut cache) = FILE_TYPE_CACHE.write() {
        cache.insert(
            path.to_path_buf(),
            CachedFileSummary {
                fingerprint: source.fingerprint,
                stamp: source.stamp,
                summary: Arc::clone(&summary),
            },
        );
    }
    Some(summary)
}

/// Record the settled stamp of bytes the cache already summarized.
fn keep_stamp(path: &Path, fingerprint: [u8; 32], stamp: Option<FileStamp>) {
    count(Step::SharedLock, 1);
    if let Ok(mut cache) = FILE_TYPE_CACHE.write()
        && let Some(entry) = cache.get_mut(path)
        && entry.fingerprint == fingerprint
    {
        entry.stamp = stamp;
    }
}
