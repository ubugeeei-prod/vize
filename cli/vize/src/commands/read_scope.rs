//! One filesystem view for a short computation on one thread.
//!
//! Several independent readers often resolve the same tsconfig chain and the
//! same package directories within one request. Inside [`read_scope`], the
//! first [`canonicalize`], [`normalized`] or [`read_to_string`] of a path on
//! this thread is remembered and later calls in the same scope get that answer. Nothing
//! outlives the scope, so no answer is reused across requests; outside a scope
//! every call goes straight to the filesystem.

#![expect(
    clippy::disallowed_types,
    reason = "file text round-trips through std String readers (serde_json, fs)"
)]

use std::cell::RefCell;
use std::io;
use std::path::{Path, PathBuf};

use vize_shared_lib::FxHashMap;

#[derive(Default)]
struct Memo {
    canonical: FxHashMap<PathBuf, Result<PathBuf, io::ErrorKind>>,
    normalized: FxHashMap<PathBuf, PathBuf>,
    /// Only successful reads: a failed read is retried and keeps its error.
    text: FxHashMap<PathBuf, std::string::String>,
}

thread_local! {
    static SCOPE: RefCell<Option<Memo>> = const { RefCell::new(None) };
}

/// Run `body` with one filesystem view on this thread. A nested scope joins
/// the enclosing one.
pub(crate) fn read_scope<R>(body: impl FnOnce() -> R) -> R {
    struct Close(bool);
    impl Drop for Close {
        fn drop(&mut self) {
            if self.0 {
                SCOPE.with(|scope| scope.borrow_mut().take());
            }
        }
    }
    let opened = SCOPE.with(|scope| {
        let mut scope = scope.borrow_mut();
        let opened = scope.is_none();
        if opened {
            *scope = Some(Memo::default());
        }
        opened
    });
    let _close = Close(opened);
    body()
}

/// `std::fs::canonicalize`, answered once per path inside a [`read_scope`].
/// A remembered failure keeps its [`io::ErrorKind`].
pub(crate) fn canonicalize(path: &Path) -> io::Result<PathBuf> {
    let remembered = SCOPE.with(|scope| {
        scope
            .borrow()
            .as_ref()
            .map(|memo| memo.canonical.get(path).cloned())
    });
    match remembered {
        Some(Some(answer)) => answer.map_err(io::Error::from),
        Some(None) => {
            let answer = std::fs::canonicalize(path);
            SCOPE.with(|scope| {
                if let Some(memo) = scope.borrow_mut().as_mut() {
                    let kept = answer.as_ref().map(Clone::clone).map_err(io::Error::kind);
                    memo.canonical.insert(path.to_path_buf(), kept);
                }
            });
            answer
        }
        None => std::fs::canonicalize(path),
    }
}

/// `normalize(path)`, computed once per path inside a [`read_scope`]. For a
/// path normalizer such as `canonicalize_non_verbatim`, which never fails.
pub(crate) fn normalized(path: &Path, normalize: impl FnOnce(&Path) -> PathBuf) -> PathBuf {
    let remembered = SCOPE.with(|scope| {
        scope
            .borrow()
            .as_ref()
            .map(|memo| memo.normalized.get(path).cloned())
    });
    match remembered {
        Some(Some(normalized)) => normalized,
        Some(None) => {
            let normalized = normalize(path);
            SCOPE.with(|scope| {
                if let Some(memo) = scope.borrow_mut().as_mut() {
                    memo.normalized
                        .insert(path.to_path_buf(), normalized.clone());
                }
            });
            normalized
        }
        None => normalize(path),
    }
}

/// `std::fs::read_to_string`, read once per path inside a [`read_scope`].
pub(crate) fn read_to_string(path: &Path) -> io::Result<std::string::String> {
    let remembered = SCOPE.with(|scope| {
        scope
            .borrow()
            .as_ref()
            .map(|memo| memo.text.get(path).cloned())
    });
    match remembered {
        Some(Some(text)) => Ok(text),
        Some(None) => {
            let text = std::fs::read_to_string(path)?;
            SCOPE.with(|scope| {
                if let Some(memo) = scope.borrow_mut().as_mut() {
                    memo.text.insert(path.to_path_buf(), text.clone());
                }
            });
            Ok(text)
        }
        None => std::fs::read_to_string(path),
    }
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};

    use super::{canonicalize, normalized, read_scope, read_to_string};

    #[test]
    fn a_scope_answers_each_path_once_and_forgets_on_exit() {
        let directory = tempfile::tempdir().unwrap();
        let file = directory.path().join("tsconfig.json");
        std::fs::write(&file, "{}").unwrap();
        let (first, second) = read_scope(|| {
            let first = read_to_string(&file).unwrap();
            std::fs::write(&file, r#"{"files":[]}"#).unwrap();
            (first, read_to_string(&file).unwrap())
        });
        assert_eq!((first.as_str(), second.as_str()), ("{}", "{}"));
        assert_eq!(read_to_string(&file).unwrap(), r#"{"files":[]}"#);
    }

    #[test]
    fn failures_keep_their_kind_and_reads_retry() {
        let directory = tempfile::tempdir().unwrap();
        let missing = directory.path().join("missing.json");
        read_scope(|| {
            let kind = |path| canonicalize(path).unwrap_err().kind();
            assert_eq!(kind(&missing), std::io::ErrorKind::NotFound);
            assert_eq!(kind(&missing), std::io::ErrorKind::NotFound);
            let error = read_to_string(&missing).unwrap_err();
            assert_eq!(error.kind(), std::io::ErrorKind::NotFound);
            std::fs::write(&missing, "{}").unwrap();
            assert_eq!(read_to_string(&missing).unwrap(), "{}");
        });
    }

    #[test]
    fn a_normalizer_runs_once_per_path_in_a_scope() {
        let calls = std::cell::Cell::new(0);
        let normalize = |path: &Path| {
            calls.set(calls.get() + 1);
            path.join("n")
        };
        let inside = read_scope(|| {
            let first = normalized(Path::new("/a"), normalize);
            (first, normalized(Path::new("/a"), normalize))
        });
        assert_eq!(inside, (PathBuf::from("/a/n"), PathBuf::from("/a/n")));
        normalized(Path::new("/a"), normalize);
        assert_eq!(calls.get(), 2);
    }

    #[test]
    fn nested_scopes_share_the_outer_view() {
        let directory = tempfile::tempdir().unwrap();
        let file = directory.path().join("a.json");
        std::fs::write(&file, "1").unwrap();
        read_scope(|| {
            read_scope(|| assert_eq!(read_to_string(&file).unwrap(), "1"));
            std::fs::write(&file, "2").unwrap();
            assert_eq!(read_to_string(&file).unwrap(), "1");
        });
    }
}
