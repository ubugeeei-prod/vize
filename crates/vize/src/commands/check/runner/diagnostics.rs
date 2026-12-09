//! Diagnostic reporting, JSON serialization, and profile artifacts for the
//! `check` runner.

use std::{
    fs,
    path::{Path, PathBuf},
};

use vize_l0::{String as CompactString, cstr, profile, profiler::global_profiler};

use crate::commands::check::reporting::JsonOutput;

mod source_context;
mod source_filter;
mod suppressions;

pub(super) use source_filter::is_reported;
pub(super) use suppressions::is_suppressed_false_positive;

/// Replace TypeScript's missing-prop error on a component's whole-props check
/// with the component-facing information that the author can act on.
pub(super) fn user_facing_type_message(is_ts2345: bool, message: &str) -> CompactString {
    if is_ts2345 && let Some(property) = missing_component_prop(message) {
        return cstr!("Missing required prop `{property}`.");
    }

    message.into()
}

/// The prop a component's whole-props check reports missing.
///
/// The check's parameter prints the component's props first, joined with the
/// attribute tail (`{ readonly count: number; } & VNodeProps & …`), and the
/// elaboration names those props as the type the prop is required in. When
/// truncation hides the tail, the props still lead the parameter; a parameter
/// that neither leads with them nor names Vue's public attrs is some other
/// call.
fn missing_component_prop(message: &str) -> Option<&str> {
    let (head, elaboration) = message.split_once('\n')?;
    let parameter = head
        .strip_prefix("Argument of type '")?
        .rsplit_once("' is not assignable to parameter of type '")?
        .1
        .strip_suffix("'.")?;
    let (property, rest) = elaboration
        .lines()
        .find_map(|line| line.strip_prefix("Property '"))?
        .split_once("' is missing in type '")?;
    let required_in = rest
        .rsplit_once("' but required in type '")?
        .1
        .strip_suffix("'.")?;
    let names_props_first = parameter
        .strip_prefix(required_in)
        .is_some_and(|tail| tail.starts_with(" & "));
    (names_props_first || crate::render::hints::names_component_props(parameter))
        .then_some(property)
}

pub(super) fn emit_json_output(json_output: JsonOutput) -> Result<(), CompactString> {
    let output = serde_json::to_string_pretty(&json_output)
        .map_err(|error| cstr!("Failed to serialize check output: {error}"))?;
    println!("{output}");
    Ok(())
}

#[expect(clippy::disallowed_types, reason = "serde_json keys are std String")]
pub(super) fn render_diagnostics(
    diagnostics: &[vize_canon::BatchDiagnostic],
    include_all_source_context: bool,
) -> std::collections::BTreeMap<std::string::String, Vec<std::string::String>> {
    let mut grouped = std::collections::BTreeMap::<
        std::string::String,
        Vec<(u32, u32, std::string::String)>,
    >::new();
    let mut source_context = source_context::SourceContextCache::default();

    for diagnostic in diagnostics {
        let severity = match diagnostic.severity {
            1 => "error",
            2 => "warning",
            3 => "info",
            _ => "hint",
        };
        let code = diagnostic
            .code
            .map(|code| cstr!(" [TS{}]", code))
            .unwrap_or_default();
        let user_facing_message =
            user_facing_type_message(diagnostic.code == Some(2345), &diagnostic.message);
        // Machine-readable template diagnostics still need the authored expression:
        // consumers use it to distinguish a failing member from its receiver.
        // Script and plain TypeScript JSON stay concise, while text output opts every
        // source type into the same context renderer.
        let include_source_context = include_all_source_context
            || diagnostic.block_type == Some(vize_canon::SfcBlockType::Template);
        let message = if include_source_context {
            source_context
                .render(diagnostic)
                .map(|context| cstr!("{user_facing_message} (source: {context})"))
                .unwrap_or(user_facing_message)
        } else {
            user_facing_message
        };
        let rendered = cstr!(
            "{}:{}:{}{} {}",
            severity,
            diagnostic.line + 1,
            diagnostic.column + 1,
            code,
            message
        )
        .into();
        grouped
            .entry(diagnostic.file.to_string_lossy().into_owned())
            .or_default()
            .push((diagnostic.line, diagnostic.column, rendered));
    }

    grouped
        .into_iter()
        .map(|(file, mut diagnostics)| {
            diagnostics.sort_by(|left, right| {
                left.0
                    .cmp(&right.0)
                    .then_with(|| left.1.cmp(&right.1))
                    .then_with(|| left.2.cmp(&right.2))
            });
            let rendered = diagnostics
                .into_iter()
                .map(|(_, _, rendered)| rendered)
                .collect();
            (file, rendered)
        })
        .collect()
}

/// Whether a `--save-virtual-ts-for` target names the shared ambient helpers
/// file (`__vize_helpers.d.ts`) rather than a per-`.vue` virtual module.
///
/// Matched purely on the file name so the flag accepts the bare
/// `__vize_helpers.d.ts`, a relative path, or an absolute path interchangeably.
pub(super) fn is_shared_helpers_target(requested_path: &Path) -> bool {
    requested_path
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name == vize_canon::virtual_ts::SHARED_PREAMBLE_FILE_NAME)
}

/// A single saved helpers file must describe every selected program exactly.
pub(super) fn select_shared_helpers<'a>(
    preambles: impl IntoIterator<Item = &'a str>,
) -> Result<Option<&'a str>, CompactString> {
    let mut selected = None;
    for preamble in preambles {
        if let Some(previous) = selected {
            if previous != preamble {
                return Err(cstr!(
                    "Shared Virtual TS helpers differ between tsconfig programs; select a single --tsconfig when saving __vize_helpers.d.ts"
                ));
            }
        } else {
            selected = Some(preamble);
        }
    }
    Ok(selected)
}

/// Save the generated virtual TypeScript for a single `--save-virtual-ts-for`
/// target.
///
/// A target that names the shared helpers file (`__vize_helpers.d.ts`) writes
/// the selected program's configured helpers preamble verbatim at the
/// requested location. Every other target resolves to a generated per-`.vue`
/// virtual module and is written next to its source as `<file>.virtual.ts`,
/// exactly as before.
///
pub(super) fn save_virtual_ts_for_path<'a>(
    requested_path: &Path,
    cwd: &Path,
    candidates: impl IntoIterator<Item = (&'a Path, &'a str)>,
    shared_helpers: Option<&str>,
) -> Result<PathBuf, CompactString> {
    if is_shared_helpers_target(requested_path) {
        let helpers =
            shared_helpers.ok_or_else(|| cstr!("No shared Virtual TS helpers were generated"))?;
        return save_shared_helpers_virtual_ts(requested_path, cwd, helpers);
    }

    let requested_path = normalize_requested_virtual_ts_path(cwd, requested_path);
    let Some((original_path, content)) = candidates
        .into_iter()
        .find(|(candidate_path, _)| paths_refer_to_same_file(candidate_path, &requested_path))
    else {
        return Err(cstr!(
            "Virtual TS for {} was not generated",
            requested_path.display()
        ));
    };

    let target = virtual_ts_save_path(original_path)?;
    write_virtual_ts(&target, content)
}

/// Save several `--save-virtual-ts-for` targets in one run, writing each one in
/// turn and reporting every saved path. A failure on any target aborts the run.
pub(super) fn save_virtual_ts_targets<'a, C>(
    requested_paths: &[PathBuf],
    cwd: &Path,
    candidates: impl Fn() -> C,
    quiet: bool,
    shared_helpers: Option<&str>,
) -> Result<(), CompactString>
where
    C: IntoIterator<Item = (&'a Path, &'a str)>,
{
    for requested_path in requested_paths {
        let target = save_virtual_ts_for_path(requested_path, cwd, candidates(), shared_helpers)?;
        if !quiet {
            eprintln!("Saved Virtual TS to {}", target.display());
        }
    }
    Ok(())
}

/// Write the shared ambient helpers preamble to the requested location.
fn save_shared_helpers_virtual_ts(
    requested_path: &Path,
    cwd: &Path,
    content: &str,
) -> Result<PathBuf, CompactString> {
    let target = if requested_path.is_absolute() {
        requested_path.to_path_buf()
    } else {
        cwd.join(requested_path)
    };
    write_virtual_ts(&target, content)
}

fn write_virtual_ts(target: &Path, content: &str) -> Result<PathBuf, CompactString> {
    let bytes = content.len();
    match profile!(
        "cli.check.save_virtual_ts.write",
        fs::write(target, content)
    ) {
        Ok(()) => {
            global_profiler().record_fs_write(bytes);
            Ok(target.to_path_buf())
        }
        Err(error) => {
            global_profiler().record_fs_write_failure(bytes);
            Err(cstr!("Failed to write {}: {}", target.display(), error))
        }
    }
}

fn virtual_ts_save_path(original_path: &Path) -> Result<PathBuf, CompactString> {
    let file_name = original_path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| {
            cstr!(
                "Cannot derive Virtual TS output path for {}",
                original_path.display()
            )
        })?;
    let mut target = original_path.to_path_buf();
    target.set_file_name(cstr!("{file_name}.virtual.ts").as_str());
    Ok(target)
}

fn normalize_requested_virtual_ts_path(cwd: &Path, path: &Path) -> PathBuf {
    let absolute = if path.is_absolute() {
        path.to_path_buf()
    } else {
        cwd.join(path)
    };
    vize_carton::path::canonicalize_non_verbatim(&absolute)
}

fn paths_refer_to_same_file(candidate_path: &Path, requested_path: &Path) -> bool {
    let candidate_path = vize_carton::path::canonicalize_non_verbatim(candidate_path);
    candidate_path == requested_path
}

pub(super) fn write_profile_virtual_ts(files: &[&vize_canon::VirtualFile]) {
    let profile_dir = PathBuf::from("node_modules/.vize/check-profile");
    if profile_dir.exists() {
        match profile!(
            "cli.check.profile_artifact.remove_dir_all",
            fs::remove_dir_all(&profile_dir)
        ) {
            Ok(()) => global_profiler().record_fs_remove_dir_all(),
            Err(error) => {
                global_profiler().record_fs_remove_dir_all_failure();
                eprintln!(
                    "Failed to clean profile directory {}: {}",
                    profile_dir.display(),
                    error
                );
                return;
            }
        }
    }

    match profile!(
        "cli.check.profile_artifact.create_dir_all",
        fs::create_dir_all(&profile_dir)
    ) {
        Ok(()) => global_profiler().record_fs_create_dir_all(),
        Err(error) => {
            global_profiler().record_fs_create_dir_all_failure();
            eprintln!("Failed to create profile directory: {}", error);
            return;
        }
    }

    for file in files {
        let file_name = file
            .original_path
            .file_name()
            .and_then(|name| name.to_str())
            .map(|name| cstr!("{name}.ts"))
            .unwrap_or_else(|| "unknown.ts".into());
        let target = profile_dir.join(file_name.as_str());
        let bytes = file.content.len();
        match profile!(
            "cli.check.profile_artifact.write",
            fs::write(&target, &file.content)
        ) {
            Ok(()) => global_profiler().record_fs_write(bytes),
            Err(error) => {
                global_profiler().record_fs_write_failure(bytes);
                eprintln!("Failed to write {}: {}", target.display(), error);
            }
        }
    }

    eprintln!(
        "\x1b[33mProfile:\x1b[0m Virtual TS files written to {}",
        profile_dir.display()
    );
}

#[cfg(test)]
mod tests;
