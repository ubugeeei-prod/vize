//! Which program files declare a module augmentation.
//!
//! Vize's own sources are classified from the generated text it already holds,
//! and the few other files Vize writes below the project's virtual root are
//! read. A cold run reads no installed package file: those stay `unread`, and
//! only Corsa's recorded version vouches for them. When one leaves the program
//! it is read then; when its version changes its former content is unknown, so
//! the run repeats without the build info.

use std::path::{Component, Path, PathBuf};

use memchr::memmem;
use serde::{Deserialize, Serialize};
use vize_carton::{FxHashMap, FxHashSet, String};

use super::super::global_scope::ProgramFile;
use crate::batch::VirtualProject;

/// The augmentation state a receipt records for the next run.
#[derive(Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub(super) struct Augmentations {
    /// Program files that declare a module augmentation.
    pub(super) declaring: Vec<String>,
    /// Installed files whose content no run has read.
    pub(super) unread: Vec<String>,
}

/// How the current run classifies program files.
pub(super) struct Sources<'a> {
    directory: &'a Path,
    virtual_root: String,
    generated: FxHashMap<String, bool>,
}

impl<'a> Sources<'a> {
    /// `directory` holds the build info its file names are relative to.
    pub(super) fn new(directory: &'a Path, project: &VirtualProject) -> Self {
        let files = project.virtual_files_sorted();
        Self::from_generated(
            directory,
            project.virtual_root(),
            files
                .iter()
                .map(|file| (file.virtual_path.as_path(), file.content.as_bytes())),
        )
    }

    fn from_generated<'f>(
        directory: &'a Path,
        virtual_root: &Path,
        generated: impl Iterator<Item = (&'f Path, &'f [u8])>,
    ) -> Self {
        Self {
            directory,
            virtual_root: path_key(virtual_root),
            generated: generated
                .map(|(path, content)| (path_key(path), declares(content)))
                .collect(),
        }
    }

    /// The file's current state: `None` for an installed file not read.
    fn classify(&self, name: &str, read_installed: bool) -> Option<bool> {
        let path = self.directory.join(name);
        let key = path_key(&path);
        if let Some(declaring) = self.generated.get(&key) {
            return Some(*declaring);
        }
        let written_by_vize = key
            .strip_prefix(self.virtual_root.as_str())
            .is_some_and(|rest| rest.starts_with(std::path::MAIN_SEPARATOR));
        (written_by_vize || read_installed).then(|| read_declares(&path).unwrap_or(false))
    }
}

/// The state after a run that reused nothing.
pub(super) fn cold(files: &[ProgramFile], sources: &Sources<'_>) -> Augmentations {
    let mut augmentations = Augmentations::default();
    for file in files.iter().filter(|file| !file.global) {
        match sources.classify(&file.name, false) {
            Some(true) => augmentations.declaring.push(file.name.clone()),
            Some(false) => {}
            None => augmentations.unread.push(file.name.clone()),
        }
    }
    augmentations.declaring.sort_unstable();
    augmentations.unread.sort_unstable();
    augmentations
}

/// Whether an augmenting file joined, changed or left the program, and the
/// state after the run. Only joined, changed and unread departed files are
/// classified.
pub(super) fn changed(
    previous: &[ProgramFile],
    current: &[ProgramFile],
    recorded: &Augmentations,
    sources: &Sources<'_>,
) -> (bool, Augmentations) {
    let declaring = set(&recorded.declaring);
    let unread = set(&recorded.unread);
    let versions = previous
        .iter()
        .map(|file| (file.name.as_str(), file.version.as_str()))
        .collect::<FxHashMap<_, _>>();
    let names = current
        .iter()
        .map(|file| file.name.as_str())
        .collect::<FxHashSet<_>>();
    let mut stale = previous
        .iter()
        .filter(|file| !names.contains(file.name.as_str()))
        .any(|file| {
            declaring.contains(file.name.as_str())
                || (unread.contains(file.name.as_str())
                    && read_declares(&sources.directory.join(file.name.as_str())).unwrap_or(true))
        });
    let mut next = Augmentations::default();
    for file in current.iter().filter(|file| !file.global) {
        let name = file.name.as_str();
        let version = versions.get(name);
        if version == Some(&file.version.as_str()) {
            if declaring.contains(name) {
                next.declaring.push(file.name.clone());
            } else if unread.contains(name) {
                next.unread.push(file.name.clone());
            }
            continue;
        }
        let now = sources.classify(name, true).unwrap_or(false);
        let unknown_before = version.is_some() && unread.contains(name);
        stale |= now || declaring.contains(name) || unknown_before;
        if now {
            next.declaring.push(file.name.clone());
        }
    }
    next.declaring.sort_unstable();
    next.unread.sort_unstable();
    (stale, next)
}

fn set(names: &[String]) -> FxHashSet<&str> {
    names.iter().map(String::as_str).collect()
}

fn read_declares(path: &Path) -> Option<bool> {
    std::fs::read(path).ok().map(|content| declares(&content))
}

/// `declare module` or `declare global` anywhere in the text.
fn declares(content: &[u8]) -> bool {
    memmem::find_iter(content, b"declare ").any(|start| {
        content
            .get(start + b"declare ".len()..)
            .is_some_and(|rest| rest.starts_with(b"module") || rest.starts_with(b"global"))
    })
}

/// A lexically normalized, case-folded path: Corsa folds the case of its file
/// names on case-insensitive hosts.
fn path_key(path: &Path) -> String {
    let mut normalized = PathBuf::new();
    for component in path.components() {
        match component {
            Component::ParentDir => {
                normalized.pop();
            }
            Component::CurDir => {}
            other => normalized.push(other),
        }
    }
    let mut key = String::default();
    for character in normalized.to_string_lossy().chars() {
        key.extend(character.to_lowercase());
    }
    key
}

#[cfg(test)]
mod tests;
