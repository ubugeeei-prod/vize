//! Batch-scoped memo of [`resolve_candidate_path`] probes.

use std::path::PathBuf;
use std::sync::{LazyLock, RwLock};

use vize_carton::FxHashMap;

use super::super::super::batch_epoch::{NO_EPOCH, current_batch_epoch};
use super::{
    INDEX_CANDIDATES, RESOLVE_EXTENSIONS, canonicalize_or_original,
    resolve_ts_source_path_for_runtime_specifier,
};

/// Candidate probes of the current batch generation: `candidate -> resolved`.
/// A miss probes up to seventeen paths, and every SFC of a project asks for
/// the same few candidates, so within a batch, whose files hold still, each
/// candidate is probed once, misses included. Outside a batch nothing is kept.
struct CandidateProbes {
    epoch: u64,
    resolved: FxHashMap<PathBuf, Option<PathBuf>>,
}

static CANDIDATE_PROBES: LazyLock<RwLock<CandidateProbes>> = LazyLock::new(|| {
    RwLock::new(CandidateProbes {
        epoch: NO_EPOCH,
        resolved: FxHashMap::default(),
    })
});

pub(super) fn resolve_candidate_path(candidate: PathBuf) -> Option<PathBuf> {
    let epoch = current_batch_epoch();
    if epoch == NO_EPOCH {
        return probe_candidate_path(candidate);
    }
    if let Ok(probes) = CANDIDATE_PROBES.read()
        && probes.epoch == epoch
        && let Some(resolved) = probes.resolved.get(&candidate)
    {
        return resolved.clone();
    }
    let resolved = probe_candidate_path(candidate.clone());
    if let Ok(mut probes) = CANDIDATE_PROBES.write() {
        if probes.epoch != epoch {
            probes.epoch = epoch;
            probes.resolved.clear();
        }
        probes.resolved.insert(candidate, resolved.clone());
    }
    resolved
}

fn probe_candidate_path(candidate: PathBuf) -> Option<PathBuf> {
    // This resolver only serves type-bearing imports. For runtime
    // specifiers, prefer the TypeScript/declaration counterpart even when the
    // published runtime file exists beside it.
    if let Some(ts_source_path) = resolve_ts_source_path_for_runtime_specifier(&candidate) {
        return Some(ts_source_path);
    }

    if candidate.is_file() {
        return canonicalize_or_original(candidate);
    }

    for ext in RESOLVE_EXTENSIONS {
        let mut with_ext = candidate.clone().into_os_string();
        with_ext.push(ext);
        let path = PathBuf::from(with_ext);
        if path.is_file() {
            return canonicalize_or_original(path);
        }
    }

    if candidate.is_dir() {
        for index_name in INDEX_CANDIDATES {
            let path = candidate.join(index_name);
            if path.is_file() {
                return canonicalize_or_original(path);
            }
        }
    }

    None
}
