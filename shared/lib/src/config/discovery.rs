//! Project selection over the caller's ordered, observed filesystem probes.

use std::path::{Path, PathBuf};

/// Probe this directory's configuration names in the host's declared order.
/// The first successful candidate is returned without probing later names.
#[inline]
pub fn project_config_in<E>(
    directory: &Path,
    names: &[&str],
    mut probe: impl FnMut(&Path) -> Result<bool, E>,
) -> Result<Option<PathBuf>, E> {
    for name in names {
        let candidate = directory.join(name);
        if probe(&candidate)? {
            return Ok(Some(candidate));
        }
    }
    Ok(None)
}

/// Select the nearest configuration using the host's existing probe policy.
///
/// `directory` is already the host-selected starting directory. At each
/// ancestor, `names` are tried in their declared order. An optional lexical
/// `boundary` is inclusive and prevents probing outside that subtree.
/// The host decides whether a candidate exists or is readable and retains its
/// observations and errors. This function performs no I/O, normalization,
/// caching, parsing or project-reference selection.
#[inline]
pub fn find_project_config<E>(
    directory: &Path,
    boundary: Option<&Path>,
    names: &[&str],
    mut probe: impl FnMut(&Path) -> Result<bool, E>,
) -> Result<Option<PathBuf>, E> {
    let mut current = Some(directory);
    while let Some(dir) = current.filter(|dir| boundary.is_none_or(|root| dir.starts_with(root))) {
        if let Some(candidate) = project_config_in(dir, names, &mut probe)? {
            return Ok(Some(candidate));
        }
        if boundary.is_some_and(|root| dir == root) {
            break;
        }
        current = dir.parent();
    }
    Ok(None)
}

/// Select the nearest configuration through the host's existing directory query.
///
/// Hosts that already outline their per-directory query can retain that call
/// boundary. The shared traversal keeps the same inclusive lexical boundary,
/// stopping at the first selection. This infallible entry point does not wrap
/// the host's existing `Option<PathBuf>` in another return representation.
#[inline]
pub fn find_project_config_by(
    directory: &Path,
    boundary: Option<&Path>,
    mut select: impl FnMut(&Path) -> Option<PathBuf>,
) -> Option<PathBuf> {
    let mut current = Some(directory);
    while let Some(dir) = current.filter(|dir| boundary.is_none_or(|root| dir.starts_with(root))) {
        if let Some(candidate) = select(dir) {
            return Some(candidate);
        }
        if boundary.is_some_and(|root| dir == root) {
            break;
        }
        current = dir.parent();
    }
    None
}

#[cfg(test)]
mod tests;
