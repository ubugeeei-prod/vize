//! P5-13: one manifest-checked content key for in-process and disk reuse.
//!
//! The full SFC is the conservative L0 key. Cached diagnostics contain
//! file-absolute spans, so a shift above the template must invalidate them.
//! The plugin's other batch inputs are the exactly declared P5-1b manifest.

#![expect(
    clippy::disallowed_types,
    reason = "N-API values cross the boundary as std `String`s"
)]
#![expect(
    clippy::disallowed_methods,
    reason = "N-API values cross the boundary as std `String`s"
)]
#![expect(
    clippy::disallowed_macros,
    reason = "N-API values cross the boundary as std `String`s"
)]

use std::collections::{HashMap, VecDeque};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};

use serde::{Deserialize, Serialize};
use vize_shared_lib::key::{AmbientInput, CachedArtifact, KeyManifest, source_block_key};

use super::batch::{BATCH_SCHEMA, PluginDiagnostic, PluginSpec};
use super::error::HostError;

const CACHE_SCHEMA: u32 = 2;
const MAX_ENTRIES: usize = 256;
const MAX_BYTES: usize = 4 * 1024 * 1024;

/// An explicitly declared plugin-owned input, such as a rule option or env value.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PluginCacheInput<'a> {
    pub name: &'a str,
    pub value: &'a str,
}

/// A cache opt-in is invalid until the author declares even an empty input
/// list; equal names cannot hide different values by their order.
pub fn validate_cache_inputs(
    plugin: &str,
    declared: bool,
    inputs: &[PluginCacheInput<'_>],
) -> Result<(), HostError> {
    if !declared {
        return Err(HostError::InvalidCacheInputs {
            plugin: plugin.to_owned(),
            detail: "declare cacheInputs, even when it is empty".to_owned(),
        });
    }
    if inputs.iter().any(|input| input.name.starts_with("@vize/")) {
        return Err(HostError::InvalidCacheInputs {
            plugin: plugin.to_owned(),
            detail: "input names starting with @vize/ are reserved for host dependency stamps"
                .into(),
        });
    }
    let mut names: Vec<&str> = inputs.iter().map(|input| input.name).collect();
    names.sort_unstable();
    if let Some(name) = names.iter().find(|name| name.is_empty()) {
        return Err(HostError::InvalidCacheInputs {
            plugin: plugin.to_owned(),
            detail: format!("input name `{name}` is empty"),
        });
    }
    if let Some([name, _]) = names
        .windows(2)
        .find(|pair| matches!(pair, [left, right] if left == right))
    {
        return Err(HostError::InvalidCacheInputs {
            plugin: plugin.to_owned(),
            detail: format!("input name `{name}` is duplicated"),
        });
    }
    Ok(())
}

/// The L0 content key with every non-content batch input declared and folded.
/// `None` means the result cannot be keyed and must not be cached.
#[must_use]
pub fn content_key(
    source: &str,
    filename: &str,
    spec: &PluginSpec<'_>,
    inputs: &[PluginCacheInput<'_>],
) -> Option<String> {
    content_key_for_build(
        source,
        filename,
        spec,
        inputs,
        env!("VIZE_PLUGIN_HOST_BUILD_ID"),
    )
}

/// The build identity is explicit here so a test can pin revision invalidation.
#[must_use]
pub fn content_key_for_build(
    source: &str,
    filename: &str,
    spec: &PluginSpec<'_>,
    inputs: &[PluginCacheInput<'_>],
    build_id: &str,
) -> Option<String> {
    let identity = serde_json::json!([spec.name, filename]).to_string();
    let visits = serde_json::to_string(&spec.visit).ok()?;
    let demands = serde_json::to_string(spec.demands).ok()?;
    let mut inputs = inputs.to_vec();
    inputs.sort_unstable_by(|left, right| left.name.cmp(right.name));
    let inputs = serde_json::to_string(
        &inputs
            .iter()
            .map(|input| (input.name, input.value))
            .collect::<Vec<_>>(),
    )
    .ok()?;
    let toolchain = format!(
        "{}:{BATCH_SCHEMA}:{CACHE_SCHEMA}:{build_id}",
        env!("CARGO_PKG_VERSION"),
    );
    let features = format!(
        "legacy={};glyph={}",
        cfg!(feature = "legacy"),
        cfg!(feature = "glyph")
    );
    let manifest = KeyManifest::new()
        .with(AmbientInput::ToolchainVersion, &toolchain)
        .with(AmbientInput::FeatureFlags, &features)
        .with(AmbientInput::PluginIdentity, &identity)
        .with(AmbientInput::PluginVersion, spec.version)
        .with(AmbientInput::PluginCode, spec.fingerprint)
        .with(AmbientInput::PluginVisits, &visits)
        .with(AmbientInput::PluginDemands, &demands)
        .with(AmbientInput::PluginInputs, &inputs);
    source_block_key("plugin-document", &[], source)
        .with_manifest(CachedArtifact::PluginResult, &manifest)
        .ok()
        .map(|key| key.to_string())
}

#[derive(Default)]
pub struct PluginCache {
    entries: HashMap<String, (Vec<PluginDiagnostic>, usize)>,
    order: VecDeque<String>,
    bytes: usize,
}

#[derive(Serialize, Deserialize)]
struct CacheFile {
    schema: u32,
    key: String,
    diagnostics: Vec<PluginDiagnostic>,
}

impl PluginCache {
    /// Read a result from memory or an optional cross-process disk store.
    /// A missing, torn or stale disk entry is a miss, never a diagnostic.
    pub fn get(&mut self, key: &str, dir: Option<&Path>) -> Option<Vec<PluginDiagnostic>> {
        if let Some((found, _)) = self.entries.get(key) {
            let found = found.clone();
            if let Some(dir) = dir
                && !path(dir, key).is_some_and(|at| at.is_file())
            {
                self.write(key, &found, dir);
            }
            return Some(found);
        }
        let at = path(dir?, key)?;
        if fs::metadata(&at).ok()?.len() > MAX_BYTES as u64 {
            return None;
        }
        let bytes = fs::read(&at).ok()?;
        let Ok(file) = serde_json::from_slice::<CacheFile>(&bytes) else {
            let _ = fs::remove_file(at);
            return None;
        };
        if file.schema != CACHE_SCHEMA || file.key != key {
            let _ = fs::remove_file(at);
            return None;
        }
        self.remember(key, file.diagnostics.clone());
        Some(file.diagnostics)
    }

    /// Store the exact mapped diagnostics under the same key on both tiers.
    pub fn put(&mut self, key: &str, diagnostics: Vec<PluginDiagnostic>, dir: Option<&Path>) {
        if let Some(dir) = dir {
            self.write(key, &diagnostics, dir);
        }
        self.remember(key, diagnostics);
    }

    fn remember(&mut self, key: &str, diagnostics: Vec<PluginDiagnostic>) {
        let Ok(encoded) = serde_json::to_vec(&diagnostics) else {
            return;
        };
        let bytes = key.len().saturating_add(encoded.len());
        if bytes > MAX_BYTES {
            return;
        }
        if let Some((_, previous)) = self.entries.remove(key) {
            self.bytes = self.bytes.saturating_sub(previous);
            self.order.retain(|entry| entry != key);
        }
        while self.entries.len() >= MAX_ENTRIES || self.bytes.saturating_add(bytes) > MAX_BYTES {
            let Some(oldest) = self.order.pop_front() else {
                break;
            };
            if let Some((_, removed)) = self.entries.remove(&oldest) {
                self.bytes = self.bytes.saturating_sub(removed);
            }
        }
        self.bytes = self.bytes.saturating_add(bytes);
        self.order.push_back(key.to_owned());
        self.entries.insert(key.to_owned(), (diagnostics, bytes));
    }

    fn write(&self, key: &str, diagnostics: &[PluginDiagnostic], dir: &Path) {
        if fs::create_dir_all(dir).is_err() {
            return;
        }
        let file = CacheFile {
            schema: CACHE_SCHEMA,
            key: key.to_owned(),
            diagnostics: diagnostics.to_vec(),
        };
        let Ok(bytes) = serde_json::to_vec(&file) else {
            return;
        };
        if bytes.len() > MAX_BYTES {
            return;
        }
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let Some(at) = path(dir, key) else {
            return;
        };
        let temporary = at.with_extension(format!(
            "{}.{}.tmp",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        let Ok(mut writer) = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temporary)
        else {
            return;
        };
        if writer.write_all(&bytes).is_ok() && writer.sync_all().is_ok() {
            drop(writer);
            if fs::rename(&temporary, &at).is_ok() {
                return;
            }
        }
        let _ = fs::remove_file(temporary);
    }
}

fn path(dir: &Path, key: &str) -> Option<PathBuf> {
    // `key` comes from ArtifactKey's own display implementation. Only its
    // digest enters the filename, never a plugin- or user-supplied path; a key
    // without one has no disk entry.
    let (_, digest) = key.rsplit_once(':')?;
    Some(dir.join(format!("plugin-result-v{CACHE_SCHEMA}-{digest}.json")))
}

pub fn cache() -> &'static Mutex<PluginCache> {
    static CACHE: OnceLock<Mutex<PluginCache>> = OnceLock::new();
    CACHE.get_or_init(Mutex::default)
}

#[cfg(test)]
mod migration;
