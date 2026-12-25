//! Conditional package exports for the owning TypeScript project's conditions.
//!
//! Preserve manifest key order locally: serde_json's default object sorts keys,
//! but conditional export priority is the package author's declaration order.

use serde::Deserialize;
use std::path::{Path, PathBuf};
use vize_carton::{String, ToCompactString, cstr};
pub(super) use vize_shared_lib::typescript_project::ExportSelection as Selection;
use vize_shared_lib::typescript_project::ExportTarget as Target;

#[derive(Deserialize)]
struct Manifest {
    exports: Target,
}

/// The existing file `bundler` resolution selects with its default conditions
/// (`types`, `import`, `default`), without the exclusion a custom condition
/// list enforces: the legacy resolver keeps its own fallbacks after a miss.
pub(super) fn bundler_entry(
    package: &Path,
    manifest: &str,
    subpath: &str,
    probe: impl Fn(PathBuf) -> Option<PathBuf>,
) -> Option<PathBuf> {
    let conditions = [String::from("types"), String::from("import")];
    match resolve(package, manifest, subpath, &conditions, probe)? {
        Selection::Path(path) => Some(path),
        Selection::Excluded => None,
    }
}

pub(super) fn resolve(
    package: &Path,
    manifest: &str,
    subpath: &str,
    conditions: &[String],
    probe: impl Fn(PathBuf) -> Option<PathBuf>,
) -> Option<Selection> {
    let manifest: Manifest = serde_json::from_str(manifest).ok()?;
    let key = if subpath.is_empty() {
        String::from(".")
    } else {
        cstr!("./{subpath}")
    };
    let mut wildcard = None;
    let target = match &manifest.exports {
        Target::Object(entries) if entries.iter().any(|(key, _)| key.starts_with('.')) => {
            if let Some((_, target)) = entries.iter().find(|(entry, _)| entry == key) {
                target
            } else {
                let mut matched = None;
                for (pattern, target) in entries {
                    let Some((prefix, suffix)) = pattern.split_once('*') else {
                        continue;
                    };
                    let Some(captured) = key
                        .strip_prefix(prefix)
                        .and_then(|rest| rest.strip_suffix(suffix))
                    else {
                        continue;
                    };
                    if matched.is_none_or(|(before_prefix, before_suffix, _, _)| {
                        (prefix.len(), suffix.len()) > (before_prefix, before_suffix)
                    }) {
                        matched = Some((prefix.len(), suffix.len(), captured, target));
                    }
                }
                let Some((_, _, captured, target)) = matched else {
                    return Some(Selection::Excluded);
                };
                wildcard = Some(captured);
                target
            }
        }
        target if subpath.is_empty() => target,
        _ => return Some(Selection::Excluded),
    };
    // Once an exports map owns the route, an inactive or missing target
    // must not fall back to unrelated top-level/physical declarations.
    target
        .select(
            &|key| conditions.iter().any(|condition| condition == key),
            &mut |target| {
                let relative = target.strip_prefix("./")?;
                let relative = wildcard.map_or_else(
                    || relative.to_compact_string(),
                    |capture| relative.replace('*', capture).to_compact_string(),
                );
                if relative
                    .split('/')
                    .any(|segment| segment == ".." || segment == "node_modules")
                {
                    return None;
                }
                probe(package.join(relative.as_str()))
            },
        )
        .or(Some(Selection::Excluded))
}
