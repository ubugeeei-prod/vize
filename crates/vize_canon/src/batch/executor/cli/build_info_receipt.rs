//! What a reused `--incremental` build info must agree with.
//!
//! Corsa checks its build info against the compiler options and file versions
//! it records. A receipt beside the build info covers the rest of what decides
//! the diagnostics: the Vize build that generated the program, the Corsa
//! runtime, the checker count, and the generated config's options and
//! declaration roots. A run under a different receipt key starts without the
//! build info.
//!
//! Corsa 7.0.2 also keeps unchanged files' recorded diagnostics when a file
//! that declares a module augmentation joins the program, changes or leaves
//! it, and when a file that affects the global scope does (see
//! [`super::global_scope`]). The run then repeats without the build info. The
//! receipt lists the program's augmenting files, so a run that removes an
//! augmentation is recognized as well.

use std::path::{Path, PathBuf};

use memchr::memmem;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use vize_carton::{FxHashMap, FxHashSet, String};

use super::global_scope::{ProgramFile, global_scope_changed, program_files};
use crate::batch::declaration_path::is_declaration_file;
use crate::corsa_session_cache::corsa_build_identity;

const RECEIPT_SCHEMA: &[u8] = b"vize-cli-build-info-receipt:v1\0";
/// Installed-source storage keeps only `.tsbuildinfo` files of the directory.
const RECEIPT_EXTENSION: &str = "receipt.tsbuildinfo";

#[derive(Serialize, Deserialize)]
struct Receipt {
    key: String,
    augmentations: Vec<String>,
}

struct Recorded {
    bytes: Vec<u8>,
    augmentations: Vec<String>,
}

/// The receipt state of one CLI program's build info around a run.
pub(super) struct BuildInfoReceipt {
    path: PathBuf,
    key: Option<String>,
    recorded: Option<Recorded>,
}

impl BuildInfoReceipt {
    /// Read the receipt for `build_info` and drop the build info when it was
    /// recorded for other inputs than this run of `config_path`.
    pub(super) fn prepare(
        build_info: &Path,
        config_path: &Path,
        corsa_path: &Path,
        checkers: usize,
    ) -> std::io::Result<Self> {
        let path = build_info.with_extension(RECEIPT_EXTENSION);
        let key = run_key(config_path, corsa_path, checkers);
        let receipt = std::fs::read(&path)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<Receipt>(&bytes).ok());
        let recorded = match (&key, receipt) {
            (Some(key), Some(receipt)) if receipt.key == *key => {
                std::fs::read(build_info).ok().map(|bytes| Recorded {
                    bytes,
                    augmentations: receipt.augmentations,
                })
            }
            _ => None,
        };
        if recorded.is_none() {
            remove_if_present(build_info)?;
        }
        Ok(Self {
            path,
            key,
            recorded,
        })
    }

    /// Whether the run reused diagnostics computed without a program-wide
    /// declaration that has since joined, changed or left the program. Records
    /// the receipt for the next run; Corsa leaves the build info untouched
    /// when nothing changed, and so does this.
    pub(super) fn reused_stale_diagnostics(&self, build_info: &Path) -> std::io::Result<bool> {
        let Ok(current) = std::fs::read(build_info) else {
            return Ok(false);
        };
        if self
            .recorded
            .as_ref()
            .is_some_and(|recorded| recorded.bytes == current)
        {
            return Ok(false);
        }
        let (Some(key), Some(files)) = (&self.key, program_files(&current)) else {
            // Without a key or a readable program the next run starts over.
            remove_if_present(&self.path)?;
            return Ok(false);
        };
        let directory = build_info.parent().unwrap_or(Path::new(""));
        let previous = self
            .recorded
            .as_ref()
            .map(|recorded| (program_files(&recorded.bytes), &recorded.augmentations));
        let (stale, augmentations) = match previous {
            None => (false, augmenting_files(directory, &files)),
            // Unreadable recorded state cannot vouch for the reused diagnostics.
            Some((None, _)) => (true, augmenting_files(directory, &files)),
            Some((Some(previous), known)) => {
                let (changed, augmentations) =
                    changed_augmentations(directory, &previous, &files, known);
                (
                    changed || global_scope_changed(&previous, &files),
                    augmentations,
                )
            }
        };
        let receipt = Receipt {
            key: key.clone(),
            augmentations,
        };
        std::fs::write(&self.path, serde_json::to_vec(&receipt)?)?;
        Ok(stale)
    }
}

/// The identity of every input of a run that Corsa's build info does not
/// validate itself, or `None` when the generated config cannot be read.
fn run_key(config_path: &Path, corsa_path: &Path, checkers: usize) -> Option<String> {
    build_key(vize_build_identity(), config_path, corsa_path, checkers)
}

fn build_key(
    build: &str,
    config_path: &Path,
    corsa_path: &Path,
    checkers: usize,
) -> Option<String> {
    let mut config: Value = serde_json::from_slice(&std::fs::read(config_path).ok()?).ok()?;
    // Corsa tracks module roots itself. Declaration roots can change unchanged
    // files' diagnostics without being imported by them.
    if let Some(config) = config.as_object_mut() {
        for roots in ["files", "include"] {
            if let Some(entries) = config.get_mut(roots).and_then(Value::as_array_mut) {
                entries.retain(|entry| {
                    entry
                        .as_str()
                        .is_some_and(|entry| is_declaration_file(Path::new(entry)))
                });
            }
        }
    }
    let config = serde_json::to_vec(&config).ok()?;
    let corsa = corsa_build_identity(corsa_path);
    let checkers = (checkers as u64).to_le_bytes();
    let mut digest = Sha256::new();
    digest.update(RECEIPT_SCHEMA);
    for part in [
        env!("CARGO_PKG_VERSION").as_bytes(),
        build.as_bytes(),
        corsa.as_bytes(),
        &checkers,
        &config,
    ] {
        digest.update((part.len() as u64).to_le_bytes());
        digest.update(part);
    }
    Some(hex(&digest.finalize()))
}

/// Release versions change with every published build; a locally rebuilt
/// binary changes its executable instead.
fn vize_build_identity() -> &'static str {
    static IDENTITY: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    IDENTITY.get_or_init(|| {
        std::env::current_exe().map_or_else(|_| String::from("unknown"), corsa_build_identity)
    })
}

/// Sorted names of the files that augment a module from a module scope.
fn augmenting_files(directory: &Path, files: &[ProgramFile]) -> Vec<String> {
    let mut augmenting = files
        .iter()
        .filter(|file| declares_augmentation(directory, file))
        .map(|file| file.name.clone())
        .collect::<Vec<_>>();
    augmenting.sort_unstable();
    augmenting
}

/// Whether an augmenting file joined, changed or left the program, and the
/// program's augmenting files after the run. Only joined and changed files are
/// read.
fn changed_augmentations(
    directory: &Path,
    previous: &[ProgramFile],
    current: &[ProgramFile],
    known: &[String],
) -> (bool, Vec<String>) {
    let known = known.iter().map(String::as_str).collect::<FxHashSet<_>>();
    let versions = previous
        .iter()
        .map(|file| (file.name.as_str(), file.version.as_str()))
        .collect::<FxHashMap<_, _>>();
    let names = current
        .iter()
        .map(|file| file.name.as_str())
        .collect::<FxHashSet<_>>();
    let mut stale = known.iter().any(|name| !names.contains(name));
    let mut augmenting = Vec::new();
    for file in current {
        let name = file.name.as_str();
        if versions.get(name) == Some(&file.version.as_str()) {
            if known.contains(name) {
                augmenting.push(file.name.clone());
            }
            continue;
        }
        stale |= known.contains(name);
        if declares_augmentation(directory, file) {
            stale = true;
            augmenting.push(file.name.clone());
        }
    }
    augmenting.sort_unstable();
    (stale, augmenting)
}

/// Files that affect the global scope are tracked by their build info flag.
fn declares_augmentation(directory: &Path, file: &ProgramFile) -> bool {
    !file.global
        && std::fs::read(directory.join(file.name.as_str())).is_ok_and(|content| {
            memmem::find_iter(&content, b"declare ").any(|start| {
                content
                    .get(start + b"declare ".len()..)
                    .is_some_and(|rest| rest.starts_with(b"module") || rest.starts_with(b"global"))
            })
        })
}

fn remove_if_present(path: &Path) -> std::io::Result<()> {
    match std::fs::remove_file(path) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

fn hex(bytes: &[u8]) -> String {
    let mut encoded = String::with_capacity(bytes.len() * 2);
    for nibble in bytes.iter().flat_map(|byte| [byte >> 4, byte & 0x0f]) {
        if let Some(digit) = char::from_digit(u32::from(nibble), 16) {
            encoded.push(digit);
        }
    }
    encoded
}

#[cfg(test)]
mod tests;
