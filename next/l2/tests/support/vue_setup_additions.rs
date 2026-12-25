//! Source-bound additions to the fixed Vue/Croquis corpus inventories.
//!
//! A feature registers only its new binding observations, never a replacement
//! total or an exemption from either semantic comparison. Every registered
//! source, name and kind must be observed by the ordinary corpus walk.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Component, Path, PathBuf};

use serde::Deserialize;
use sha2::{Digest, Sha256};
use vize_ir_l2::framework::vue::{ReactiveSource, SetupBindingKind};
use vize_semantic::reactivity::ReactiveKind;
use vize_shared_lib::{String, cstr};

#[cfg(test)]
mod tests;

const DIRECTORY: &str = "next/l2/tests/fixtures/vue-setup-additions";

#[derive(Debug)]
struct Observation {
    native: String,
    oracle: String,
}

#[derive(Debug)]
struct Source {
    sha256: String,
    differences: BTreeMap<String, Observation>,
    reactive: BTreeMap<String, Observation>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Manifest {
    schema_version: u8,
    files: Vec<FileRecord>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct FileRecord {
    path: String,
    sha256: String,
    differences: Vec<BindingRecord>,
    reactive_sources: Vec<BindingRecord>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct BindingRecord {
    name: String,
    native: String,
    oracle: String,
}

/// One independent walk's exact, fully consumed additions.
#[derive(Default)]
pub struct Additions {
    sources: BTreeMap<PathBuf, Source>,
    seen_sources: BTreeSet<PathBuf>,
    seen: BTreeSet<(PathBuf, String)>,
    reactive_walk: bool,
}

/// The two original comparisons keep independent, complete consumption sets.
pub enum Walk {
    Differences,
    Reactive,
}

impl Additions {
    pub fn load(root: &Path, corpus: &[PathBuf], walk: Walk) -> Self {
        let mut files: Vec<_> = std::fs::read_dir(root.join(DIRECTORY))
            .expect("addition registry directory")
            .map(|entry| entry.expect("addition registry entry").path())
            .filter(|file| {
                file.extension()
                    .is_some_and(|extension| extension == "json")
            })
            .collect();
        files.sort();
        let mut additions = Self {
            reactive_walk: matches!(walk, Walk::Reactive),
            ..Self::default()
        };
        for file in files {
            let bytes = std::fs::read(file).expect("addition registry bytes");
            let manifest: Manifest =
                serde_json::from_slice(&bytes).expect("addition registry JSON");
            assert_eq!(manifest.schema_version, 1);
            assert!(!manifest.files.is_empty(), "empty addition manifest");
            for file in manifest.files {
                let path = PathBuf::from(file.path.as_str());
                assert!(
                    path.components()
                        .all(|part| matches!(part, Component::Normal(_)))
                );
                assert!(path.extension().is_some_and(|extension| extension == "vue"));
                let absolute = root.join(&path);
                assert_eq!(
                    corpus.iter().find(|entry| *entry == &absolute),
                    Some(&absolute),
                    "registered source missing: {path:?}"
                );
                let sha256 = file.sha256;
                assert_eq!(sha256.len(), 64);
                assert!(sha256.bytes().all(|byte| byte.is_ascii_hexdigit()));
                let source = Source {
                    sha256,
                    differences: observations(file.differences),
                    reactive: observations(file.reactive_sources),
                };
                assert!(
                    additions.sources.insert(path, source).is_none(),
                    "duplicate source"
                );
            }
        }
        additions
    }

    /// Bind the exact whole SFC consumed by the actual setup observer.
    pub fn source(&mut self, path: &Path, source: &str) {
        let Some(expected) = self.sources.get(path) else {
            return;
        };
        assert_eq!(
            digest(source),
            expected.sha256,
            "changed registered source: {path:?}"
        );
        assert!(
            self.seen_sources.insert(path.to_path_buf()),
            "source observed twice: {path:?}"
        );
    }

    /// Called only after the original known-difference predicate accepts.
    pub fn difference(
        &mut self,
        path: &Path,
        name: &str,
        native: Option<SetupBindingKind>,
        oracle: Option<SetupBindingKind>,
    ) -> bool {
        assert!(!self.reactive_walk, "difference in reactive walk");
        self.record(path, name, cstr!("{native:?}"), cstr!("{oracle:?}"), false)
    }

    /// Called after the original native/Croquis reactive-source comparison.
    pub fn reactive(
        &mut self,
        path: &Path,
        name: &str,
        native: Option<ReactiveSource>,
        oracle: Option<ReactiveKind>,
    ) -> bool {
        assert!(self.reactive_walk, "reactive source in difference walk");
        self.record(path, name, cstr!("{native:?}"), cstr!("{oracle:?}"), true)
    }

    fn record(
        &mut self,
        path: &Path,
        name: &str,
        native: String,
        oracle: String,
        reactive: bool,
    ) -> bool {
        let Some(source) = self.sources.get(path) else {
            return false;
        };
        let observations = if reactive {
            &source.reactive
        } else {
            &source.differences
        };
        let Some(expected) = observations.get(name) else {
            eprintln!(
                "unregistered setup observation: {path:?} {name} native={native} oracle={oracle} reactive={reactive}"
            );
            return false;
        };
        assert_eq!(
            self.seen_sources.get(path).map(|source| source.as_path()),
            Some(path),
            "binding lacks its observed source"
        );
        assert_eq!(
            native, expected.native,
            "changed native observation: {path:?} {name}"
        );
        assert_eq!(
            oracle, expected.oracle,
            "changed oracle observation: {path:?} {name}"
        );
        assert!(
            self.seen.insert((path.to_path_buf(), name.into())),
            "registered binding observed twice: {path:?} {name}"
        );
        true
    }

    /// Reject missing sources/bindings; unregistered observations remain in
    /// the old exact totals and therefore cannot silently grow the baseline.
    pub fn finish(self) {
        assert_eq!(
            self.seen_sources,
            self.sources.keys().cloned().collect(),
            "registered sources did not reach the actual setup observer"
        );
        let expected: BTreeSet<_> = self
            .sources
            .iter()
            .flat_map(|(path, source)| {
                let observations = if self.reactive_walk {
                    &source.reactive
                } else {
                    &source.differences
                };
                observations
                    .keys()
                    .map(move |name| (path.clone(), name.clone()))
            })
            .collect();
        assert_eq!(self.seen, expected, "registered bindings were not observed");
    }
}

fn observations(entries: Vec<BindingRecord>) -> BTreeMap<String, Observation> {
    let mut observations = BTreeMap::new();
    for entry in entries {
        assert!(!entry.name.is_empty() && !entry.native.is_empty() && !entry.oracle.is_empty());
        assert!(
            observations
                .insert(
                    entry.name,
                    Observation {
                        native: entry.native,
                        oracle: entry.oracle,
                    }
                )
                .is_none(),
            "duplicate registered binding"
        );
    }
    observations
}

fn digest(source: &str) -> String {
    let mut digest = String::default();
    for byte in Sha256::digest(source.as_bytes()) {
        use std::fmt::Write;
        write!(&mut digest, "{byte:02x}").expect("digest hex");
    }
    digest
}
