//! Self-contained snapshots of effective TypeScript compiler options.

mod observed;
pub use observed::CompilerOptionsSnapshot;

use std::path::{Path, PathBuf};

use serde_json::{Map, Value};

use crate::compiler_options::{CompilerOptionsContext, FlattenedCompilerOptions};
use vize_carton::typescript_project::is_url;
use vize_corsa::error::CorsaResult;

/// Snapshot the effective compiler options of a tsconfig chain into one
/// self-contained map. The returned options never depend on the directory of a
/// generated config: every path-bearing option is absolute. Options Canon
/// deliberately removes from the executable project remain in this snapshot
/// so the input-less option probe can still report authored config errors.
///
/// This keeps package `extends`, array `extends`, cycle handling, and
/// diamond-graph memoization in the same authority used by batch checking.
#[expect(clippy::disallowed_types, reason = "serde_json keys are std String")]
pub fn snapshot_tsconfig_compiler_options(
    project_root: &Path,
    tsconfig_path: &Path,
) -> CorsaResult<Map<std::string::String, Value>> {
    let project_root = vize_carton::path::canonicalize_non_verbatim(project_root);
    // Keep the selected spelling: relative `extends` and `types` resolve
    // beside a symlinked config, not beside its target.
    let tsconfig_path =
        std::path::absolute(tsconfig_path).unwrap_or_else(|_| tsconfig_path.to_path_buf());
    let context = CompilerOptionsContext::new(&project_root);
    let flattened = context.load_flattened(Some(&tsconfig_path), None)?;
    Ok(absolute_options(
        &project_root,
        Some(&tsconfig_path),
        flattened,
    ))
}

#[expect(clippy::disallowed_types, reason = "serde_json keys are std String")]
pub(super) fn absolute_options(
    project_root: &Path,
    selected: Option<&Path>,
    flattened: FlattenedCompilerOptions,
) -> Map<std::string::String, Value> {
    let FlattenedCompilerOptions {
        mut options,
        base_url,
        ..
    } = flattened;

    absolutize_string_option(&mut options, "rootDir", project_root);
    absolutize_string_option(&mut options, "outDir", project_root);
    absolutize_string_option(&mut options, "declarationDir", project_root);
    absolutize_string_option(&mut options, "tsBuildInfoFile", project_root);
    absolutize_string_option(&mut options, "mapRoot", project_root);
    absolutize_string_option(&mut options, "sourceRoot", project_root);
    absolutize_string_option(&mut options, "outFile", project_root);
    absolutize_array_option(&mut options, "rootDirs", project_root);
    absolutize_array_option(&mut options, "typeRoots", project_root);
    anchor_relative_types(&mut options, selected, |_| None);
    absolutize_paths(&mut options, project_root);
    if let Some(base_url) = base_url {
        options.insert(
            "baseUrl".into(),
            Value::String(absolute_project_target(project_root, &base_url).into()),
        );
    }
    options
}

#[expect(clippy::disallowed_types, reason = "serde_json keys are std String")]
fn absolutize_string_option(
    options: &mut Map<std::string::String, Value>,
    name: &str,
    project_root: &Path,
) {
    let Some(raw) = options.get(name).and_then(Value::as_str) else {
        return;
    };
    if matches!(name, "mapRoot" | "sourceRoot") && is_url(raw) {
        return;
    }
    options.insert(
        name.into(),
        Value::String(absolute_project_target(project_root, raw).into()),
    );
}

#[expect(clippy::disallowed_types, reason = "serde_json keys are std String")]
fn absolutize_array_option(
    options: &mut Map<std::string::String, Value>,
    name: &str,
    project_root: &Path,
) {
    let Some(entries) = options.get_mut(name).and_then(Value::as_array_mut) else {
        return;
    };
    for entry in entries {
        let Some(raw) = entry.as_str() else {
            continue;
        };
        *entry = Value::String(absolute_project_target(project_root, raw).into());
    }
}

#[expect(clippy::disallowed_types, reason = "serde_json keys are std String")]
fn absolutize_paths(options: &mut Map<std::string::String, Value>, project_root: &Path) {
    let Some(paths) = options.get_mut("paths").and_then(Value::as_object_mut) else {
        return;
    };
    for targets in paths.values_mut().filter_map(Value::as_array_mut) {
        for target in targets {
            let Some(raw) = target.as_str() else {
                continue;
            };
            *target = Value::String(absolute_project_target(project_root, raw).into());
        }
    }
}

/// TypeScript looks up relative type libraries beside the selected config,
/// even when the list is inherited. The generated config lives elsewhere
/// and its mirror need not contain those declarations.
#[expect(clippy::disallowed_types, reason = "serde_json keys are std String")]
#[doc(hidden)]
pub fn anchor_relative_types(
    options: &mut Map<std::string::String, Value>,
    selected: Option<&Path>,
    registered: impl Fn(&Path) -> Option<PathBuf>,
) {
    // Relative type names are also searched under custom type roots.
    // Leave that search to TypeScript, including its package/index rules.
    if options
        .get("typeRoots")
        .and_then(Value::as_array)
        .is_some_and(|roots| !roots.is_empty())
    {
        return;
    }
    let (Some(base), Some(types)) = (
        selected.and_then(Path::parent),
        options.get_mut("types").and_then(Value::as_array_mut),
    ) else {
        return;
    };
    for entry in types {
        let Some(raw) = entry.as_str() else { continue };
        if raw.starts_with("./")
            || raw.starts_with("../")
            || raw.starts_with(".\\")
            || raw.starts_with("..\\")
        {
            let target = absolute_project_target(base, &raw.replace('\\', "/"));
            // A registered declaration must have one identity. Pointing to
            // its physical file as well as including its mirror causes TS2451.
            *entry = match registered(Path::new(target.as_str())) {
                Some(path) => Value::String(path.to_string_lossy().replace('\\', "/")),
                None => Value::String(target.into()),
            };
        }
    }
}

fn absolute_project_target(project_root: &Path, raw: &str) -> vize_carton::String {
    let raw = Path::new(raw);
    let absolute = if raw.is_absolute() {
        raw.to_path_buf()
    } else {
        project_root.join(raw)
    };
    crate::paths::normalize_path_lexically(&absolute)
        .to_string_lossy()
        .replace('\\', "/")
        .into()
}
