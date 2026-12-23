//! Relative and tsconfig-path resolution used by dependency reachability.

use std::path::{Component, Path, PathBuf};

use vize_carton::{String as CompactString, cstr};

use crate::batch::AUTHORED_VUE_TS_ALIAS_SENTINEL;
use vize_carton::typescript_ownership::LinkedSources;

use crate::batch::virtual_project::passthrough::PassthroughProbes;

/// First-party classification key: workspace symlinks use physical identity.
pub(super) fn canonical_key(path: &Path, linked: &LinkedSources) -> Option<PathBuf> {
    let canonical = linked.identity(path);
    canonical.is_file().then_some(canonical)
}

pub(super) fn inside_node_modules(path: &Path) -> bool {
    path.components()
        .any(|component| matches!(component, Component::Normal(part) if part == "node_modules"))
}

pub(super) fn is_declaration_file(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| {
            name.ends_with(".d.ts") || name.ends_with(".d.mts") || name.ends_with(".d.cts")
        })
}

pub(super) fn alias_may_reach_first_party(
    pattern: &str,
    target: &str,
    project_root: &Path,
) -> bool {
    if pattern.contains('*') {
        return true;
    }
    let absolute = if Path::new(target).is_absolute() {
        PathBuf::from(target)
    } else {
        project_root.join(target)
    };
    let Some(resolved) = probe_candidates(&absolute) else {
        return false;
    };
    let Some(key) = canonical_key(&resolved, &LinkedSources::default()) else {
        return false;
    };
    !inside_node_modules(&key) && !is_declaration_file(&key)
}

pub(super) fn may_resolve_a_dependency(
    content: &str,
    alias_prefixes: &[CompactString],
    workspace_package_specifiers: &[CompactString],
) -> bool {
    crate::batch::import_rewriter::source_may_contain_relative_specifier(content)
        || alias_prefixes
            .iter()
            .any(|prefix| prefix.is_empty() || content.contains(prefix.as_str()))
        || workspace_package_specifiers
            .iter()
            .any(|specifier| content.contains(specifier.as_str()))
}

/// Resolve one specifier to a registrable first-party file, or `None`.
#[expect(clippy::disallowed_types, reason = "dependency API uses std String")]
pub(crate) fn resolve_dependency(
    specifier: &str,
    importer_dir: &Path,
    project_root: &Path,
    aliases: &[(std::string::String, std::string::String)],
) -> Option<PathBuf> {
    resolve_dependency_inner::<false, false>(specifier, importer_dir, project_root, aliases, None).0
}

/// Resolve a specifier from generated Vue TypeScript, where `.vue.ts` names
/// the mirror for an authored `.vue` file rather than an authored TypeScript
/// module with that literal name.
#[expect(clippy::disallowed_types, reason = "dependency API uses std String")]
pub(crate) fn resolve_generated_dependency(
    specifier: &str,
    importer_dir: &Path,
    project_root: &Path,
    aliases: &[(std::string::String, std::string::String)],
) -> Option<PathBuf> {
    resolve_dependency_inner::<false, true>(specifier, importer_dir, project_root, aliases, None).0
}

#[expect(clippy::disallowed_types, reason = "dependency API uses std String")]
pub(crate) fn resolve_dependency_with_inputs(
    specifier: &str,
    importer_dir: &Path,
    project_root: &Path,
    aliases: &[(std::string::String, std::string::String)],
) -> (Option<PathBuf>, Vec<PathBuf>) {
    resolve_dependency_inner::<true, false>(specifier, importer_dir, project_root, aliases, None)
}

#[expect(clippy::disallowed_types, reason = "dependency API uses std String")]
pub(crate) fn resolve_generated_dependency_with_inputs(
    specifier: &str,
    importer_dir: &Path,
    project_root: &Path,
    aliases: &[(std::string::String, std::string::String)],
) -> (Option<PathBuf>, Vec<PathBuf>) {
    resolve_dependency_inner::<true, true>(specifier, importer_dir, project_root, aliases, None)
}

/// [`resolve_dependency`] or [`resolve_generated_dependency`], probing
/// through a batch's directory listings.
#[expect(clippy::disallowed_types, reason = "dependency API uses std String")]
pub(in crate::batch::virtual_project) fn resolve_dependency_listed(
    specifier: &str,
    importer_dir: &Path,
    project_root: &Path,
    aliases: &[(std::string::String, std::string::String)],
    (generated_vue, probes): (bool, &PassthroughProbes),
) -> Option<PathBuf> {
    let probes = Some(probes);
    if generated_vue {
        resolve_dependency_inner::<false, true>(
            specifier,
            importer_dir,
            project_root,
            aliases,
            probes,
        )
        .0
    } else {
        resolve_dependency_inner::<false, false>(
            specifier,
            importer_dir,
            project_root,
            aliases,
            probes,
        )
        .0
    }
}

#[expect(clippy::disallowed_types, reason = "dependency API uses std String")]
fn resolve_dependency_inner<const RECORD_INPUTS: bool, const GENERATED_VUE: bool>(
    specifier: &str,
    importer_dir: &Path,
    project_root: &Path,
    aliases: &[(std::string::String, std::string::String)],
    probes: Option<&PassthroughProbes>,
) -> (Option<PathBuf>, Vec<PathBuf>) {
    let authored = specifier.strip_suffix(AUTHORED_VUE_TS_ALIAS_SENTINEL);
    let specifier = if let Some(authored) = authored {
        authored
    } else if GENERATED_VUE {
        match specifier.strip_suffix(".ts") {
            Some(stem) if stem.ends_with(".vue") => stem,
            _ => specifier,
        }
    } else {
        specifier
    };
    if matches!(specifier, "." | "..")
        || specifier.starts_with("./")
        || specifier.starts_with("../")
        || Path::new(specifier).is_absolute()
    {
        return probe_candidates_inner::<RECORD_INPUTS>(
            &vize_carton::typescript_ownership::join_specifier(importer_dir, specifier),
            probes,
        );
    }

    // Select the authored pattern before probing its targets. An exact key
    // wins even when it has no files; otherwise only the longest matching
    // wildcard prefix wins. Equal prefixes retain their incoming order.
    let mut selected: Option<(&str, Option<&str>, usize)> = None;
    for (pattern, _) in aliases {
        if !pattern.contains('*') && specifier == pattern.as_str() {
            selected = Some((pattern, None, 0));
            break;
        }
        let Some((prefix, suffix)) = pattern.split_once('*') else {
            continue;
        };
        if suffix.contains('*') {
            continue;
        }
        let Some(capture) = specifier
            .strip_prefix(prefix)
            .and_then(|rest| rest.strip_suffix(suffix))
        else {
            continue;
        };
        if selected.is_none_or(|(_, _, length)| prefix.len() > length) {
            selected = Some((pattern, Some(capture), prefix.len()));
        }
    }
    let Some((selected_pattern, capture, _)) = selected else {
        return (None, Vec::new());
    };
    let mut inputs = Vec::new();
    for (pattern, target) in aliases {
        if pattern != selected_pattern {
            continue;
        }
        let substituted = if let Some(capture) = capture {
            target.split_once('*').and_then(|(prefix, suffix)| {
                if suffix.contains('*') {
                    return None;
                }
                let mut joined = prefix.to_owned();
                joined.push_str(capture);
                joined.push_str(suffix);
                Some(joined)
            })
        } else {
            Some(target.clone())
        };
        let Some(substituted) = substituted else {
            continue;
        };
        let absolute = if Path::new(&substituted).is_absolute() {
            PathBuf::from(&substituted)
        } else {
            project_root.join(&substituted)
        };
        let (resolved, consulted) = probe_candidates_inner::<RECORD_INPUTS>(&absolute, probes);
        inputs.extend(consulted);
        if resolved.is_some() {
            return (resolved, inputs);
        }
    }
    (None, inputs)
}

pub(crate) fn probe_candidates(base: &Path) -> Option<PathBuf> {
    probe_candidates_inner::<false>(base, None).0
}

/// [`probe_candidates`] through a batch's directory listings.
pub(in crate::batch::virtual_project) fn probe_candidates_listed(
    base: &Path,
    probes: &PassthroughProbes,
) -> Option<PathBuf> {
    probe_candidates_inner::<false>(base, Some(probes)).0
}

fn is_file(probes: Option<&PassthroughProbes>, path: &Path) -> bool {
    probes.map_or_else(|| path.is_file(), |probes| probes.is_file(path))
}

// Only freshness-aware callers own consulted candidates. Reachability only
// needs the selected module and must not allocate a discarded path history.
fn probe_candidates_inner<const RECORD_INPUTS: bool>(
    base: &Path,
    probes: Option<&PassthroughProbes>,
) -> (Option<PathBuf>, Vec<PathBuf>) {
    let mut inputs = Vec::new();
    if RECORD_INPUTS {
        inputs.push(base.to_path_buf());
    }
    let extension = base.extension().and_then(|extension| extension.to_str());
    // TypeScript substitutes type-bearing extensions before consulting the
    // JavaScript runtime file, even when that runtime file exists. A missing
    // TypeScript file falls back to its declaration, and a `.vue` without an
    // SFC to the extensions TypeScript appends to an unknown one.
    let (replace, extensions): (bool, &[&str]) = match extension {
        Some("js" | "jsx") => (true, &["ts", "tsx", "d.ts", "js", "jsx"]),
        Some("mjs") => (true, &["mts", "d.mts", "mjs"]),
        Some("cjs") => (true, &["cts", "d.cts", "cjs"]),
        _ if is_file(probes, base) => {
            // A packaged SFC can omit named types exposed by its declaration.
            // Keep linked workspace components on their source projection.
            if extension == Some("vue") && inside_node_modules(base) {
                let declaration = base.with_extension("vue.d.ts");
                if RECORD_INPUTS {
                    inputs.push(declaration.clone());
                }
                if is_file(probes, &declaration)
                    && canonical_key(base, &LinkedSources::default())
                        .is_some_and(|path| inside_node_modules(&path))
                {
                    return (Some(declaration), inputs);
                }
            }
            return (Some(base.to_path_buf()), inputs);
        }
        Some("ts") => (true, &["tsx", "d.ts"]),
        Some("tsx") => (true, &["ts", "d.ts"]),
        Some("mts") => (true, &["d.mts"]),
        Some("cts") => (true, &["d.cts"]),
        Some("vue") => (false, &["ts", "tsx", "d.ts"]),
        Some("json") => return (None, inputs),
        _ => (
            false,
            &[
                "ts", "tsx", "d.ts", "mts", "d.mts", "cts", "d.cts", "vue", "js", "jsx", "mjs",
                "cjs",
            ],
        ),
    };
    let directory = !replace && extension != Some("vue");
    let probe_base = if replace {
        base.with_extension("")
    } else {
        base.to_path_buf()
    };
    for extension in extensions {
        let candidate = PathBuf::from(cstr!("{}.{extension}", probe_base.display()).as_str());
        if RECORD_INPUTS {
            inputs.push(candidate.clone());
        }
        if is_file(probes, &candidate) {
            return (Some(candidate), inputs);
        }
    }
    if !directory {
        return (None, inputs);
    }
    for index in [
        "index.ts",
        "index.tsx",
        "index.d.ts",
        "index.mts",
        "index.d.mts",
        "index.cts",
        "index.d.cts",
        "index.vue",
        "index.js",
        "index.jsx",
        "index.mjs",
        "index.cjs",
    ] {
        let candidate = base.join(index);
        if RECORD_INPUTS {
            inputs.push(candidate.clone());
        }
        if is_file(probes, &candidate) {
            return (Some(candidate), inputs);
        }
    }
    (None, inputs)
}

#[cfg(test)]
mod alias_tests;

#[cfg(test)]
mod precedence_tests;

#[cfg(test)]
mod directory_module_tests;

#[cfg(test)]
mod input_history_tests;
