//! `linter.tailwind`, compiled once for the Tailwind rules.
//!
//! A relative entry is resolved from the linted file's directory upwards: the
//! first ancestor that holds the entry wins. This finds `./src/app.css` from
//! any file of the project, and one entry per app in a monorepo, without the
//! host naming its config directory. A glob is matched against the file's
//! path relative to the same ancestor.

use super::class_lists::Callees;
use std::path::{Path, PathBuf};
use vize_shared_lib::String;
use vize_shared_lib::config::{TailwindEntry, TailwindSettings};

/// Where a file's Tailwind CSS entry comes from.
#[derive(Debug, Clone, Default)]
enum EntrySetting {
    /// No `linter.tailwind.entry`.
    #[default]
    Unset,
    Path(String),
    #[cfg(not(target_arch = "wasm32"))]
    Globs(Vec<(globset::GlobMatcher, String)>),
}

/// The settings every Tailwind rule shares.
#[derive(Debug, Clone, Default)]
pub(super) struct TailwindConfig {
    pub(super) callees: Callees,
    entry: EntrySetting,
}

/// The entry that applies to one file.
pub(super) enum EntryLookup {
    /// `linter.tailwind.entry` is not set.
    Unset,
    /// No glob matches this file.
    Unmatched,
    /// The configured path exists nowhere above this file.
    Missing(String),
    Found(PathBuf),
}

impl TailwindConfig {
    pub(super) fn new(settings: &TailwindSettings) -> Self {
        let entry = match &settings.entry {
            None => EntrySetting::Unset,
            Some(TailwindEntry::Path(path)) => EntrySetting::Path(path.clone()),
            #[cfg(not(target_arch = "wasm32"))]
            Some(TailwindEntry::Globs(globs)) => EntrySetting::Globs(
                globs
                    .iter()
                    .filter_map(|(glob, entry)| {
                        let matcher = globset::GlobBuilder::new(glob.trim_start_matches("./"))
                            .literal_separator(true)
                            .build()
                            .ok()?
                            .compile_matcher();
                        Some((matcher, entry.clone()))
                    })
                    .collect(),
            ),
            #[cfg(target_arch = "wasm32")]
            Some(TailwindEntry::Globs(_)) => EntrySetting::Unset,
        };
        Self {
            callees: Callees::new(settings.callees.clone()),
            entry,
        }
    }

    /// The CSS entry for the file at `filename`.
    pub(super) fn entry_for(&self, filename: &str) -> EntryLookup {
        if matches!(self.entry, EntrySetting::Unset) {
            return EntryLookup::Unset;
        }
        let Ok(file) = std::path::absolute(filename) else {
            return EntryLookup::Unmatched;
        };
        match &self.entry {
            EntrySetting::Unset => EntryLookup::Unset,
            EntrySetting::Path(path) => find_above(&file, path),
            #[cfg(not(target_arch = "wasm32"))]
            EntrySetting::Globs(globs) => {
                let mut matched = None;
                for directory in file.ancestors().skip(1) {
                    let Ok(relative) = file.strip_prefix(directory) else {
                        continue;
                    };
                    for (glob, entry) in globs {
                        if !glob.is_match(relative) {
                            continue;
                        }
                        let candidate = directory.join(entry);
                        if candidate.is_file() {
                            return EntryLookup::Found(candidate);
                        }
                        matched.get_or_insert_with(|| entry.clone());
                    }
                }
                matched.map_or(EntryLookup::Unmatched, EntryLookup::Missing)
            }
        }
    }
}

/// The first `directory/path` that exists, from the file's directory upwards.
fn find_above(file: &Path, path: &str) -> EntryLookup {
    let entry = Path::new(path);
    if entry.is_absolute() {
        return if entry.is_file() {
            EntryLookup::Found(entry.to_path_buf())
        } else {
            EntryLookup::Missing(path.into())
        };
    }
    for directory in file.ancestors().skip(1) {
        let candidate = directory.join(entry);
        if candidate.is_file() {
            return EntryLookup::Found(candidate);
        }
    }
    EntryLookup::Missing(path.into())
}
