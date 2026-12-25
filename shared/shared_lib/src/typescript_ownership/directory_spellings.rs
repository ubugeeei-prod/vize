//! Source spellings whose directory part is walked once per directory.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use super::{is_link, lexical_source, source_spellings};
use crate::FxHashMap;

/// [`source_spellings`] for the sources of one stability window.
///
/// A source's spellings check every prefix of its path for a link, and on
/// Windows canonicalize it: a dozen file-system calls per source, each one an
/// open on Windows. Every source of a directory shares that directory's
/// prefixes, so while the host holds its files still (one native batch call or
/// one CLI build) each directory is walked once and each source checks only its
/// own name. Create one per window; it never revalidates what it saw.
#[derive(Debug, Default)]
pub struct DirectorySpellings {
    directories: Mutex<FxHashMap<PathBuf, Vec<PathBuf>>>,
}

impl DirectorySpellings {
    /// The spellings [`source_spellings`] gives `source`: its directory's
    /// spellings, each joined with the source's name.
    ///
    /// A source that is a link itself takes the full walk. On Windows the
    /// canonical spelling of the directory joined with the name stands for the
    /// canonical spelling of the source: it resolves the directory's 8.3
    /// aliases, and Windows hosts compare names without case. A name that may
    /// be an 8.3 alias itself takes the full walk.
    pub fn of(&self, source: &Path) -> Vec<PathBuf> {
        let lexical = lexical_source(source);
        let (Some(directory), Some(name)) = (lexical.parent(), lexical.file_name()) else {
            return source_spellings(source);
        };
        if (cfg!(windows) && may_be_short_alias(name)) || is_link(&lexical) {
            return source_spellings(source);
        }
        self.directory(directory)
            .iter()
            .map(|spelling| spelling.join(name))
            .collect()
    }

    fn directory(&self, directory: &Path) -> Vec<PathBuf> {
        let known = self
            .directories
            .lock()
            .ok()
            .and_then(|directories| directories.get(directory).cloned());
        if let Some(spellings) = known {
            return spellings;
        }
        let spellings = source_spellings(directory);
        if let Ok(mut directories) = self.directories.lock() {
            directories.insert(directory.to_path_buf(), spellings.clone());
        }
        spellings
    }
}

fn may_be_short_alias(name: &OsStr) -> bool {
    name.as_encoded_bytes().contains(&b'~')
}

#[cfg(test)]
mod tests {
    use super::{DirectorySpellings, source_spellings};
    use std::path::PathBuf;

    fn sorted(mut spellings: Vec<PathBuf>) -> Vec<PathBuf> {
        spellings.sort();
        spellings
    }

    #[test]
    fn sources_of_a_directory_share_one_walk_and_keep_their_spellings() {
        let root = tempfile::tempdir().unwrap();
        let root = root.path().canonicalize().unwrap();
        let real = root.join("real/components");
        std::fs::create_dir_all(&real).unwrap();
        for name in ["A.vue", "B.vue", "C.vue"] {
            std::fs::write(real.join(name), "").unwrap();
        }
        let mut sources = vec![
            real.join("A.vue"),
            real.join("B.vue"),
            real.join("Missing.vue"),
            root.join("real/../real/components/C.vue"),
        ];
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(root.join("real"), root.join("linked")).unwrap();
            std::fs::write(real.join("Target.vue"), "").unwrap();
            std::os::unix::fs::symlink(real.join("Target.vue"), real.join("Link.vue")).unwrap();
            sources.extend([
                root.join("linked/components/A.vue"),
                root.join("linked/components/B.vue"),
                real.join("Link.vue"),
            ]);
        }
        let directories = DirectorySpellings::default();
        for source in &sources {
            assert_eq!(
                sorted(directories.of(source)),
                sorted(source_spellings(source)),
                "{}",
                source.display()
            );
        }
        let walked = directories.directories.lock().unwrap().len();
        assert_eq!(walked, if cfg!(unix) { 2 } else { 1 });
    }
}
