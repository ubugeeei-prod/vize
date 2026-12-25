//! File collection and glob pattern matching for the build command.

use std::{
    fmt,
    path::{Path, PathBuf},
};

use ignore::WalkBuilder;
use vize_shared_lib::profiler::global_profiler;

use self::glob::{BuildGlob, GLOB_METACHARACTERS};

mod glob;

#[derive(Debug)]
pub(super) struct CollectedFiles {
    pub files: Vec<PathBuf>,
    pub roots: Vec<PathBuf>,
}

#[derive(Debug)]
pub(super) enum InputError<'a> {
    MissingLiteral {
        input: &'a str,
    },
    NonSourceFile {
        input: &'a str,
    },
    InvalidGlob {
        input: &'a str,
        error: ::glob::PatternError,
    },
}

impl fmt::Display for InputError<'_> {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::MissingLiteral { input } => {
                write!(formatter, "Build input does not exist: {input}")
            }
            Self::NonSourceFile { input } => {
                write!(
                    formatter,
                    "Build input is not a .vue or .tsrx file: {input}"
                )
            }
            Self::InvalidGlob { input, error } => {
                write!(formatter, "Invalid glob pattern {input}: {error}")
            }
        }
    }
}

#[derive(Debug)]
enum BuildInput<'a> {
    File(&'a Path),
    Directory(&'a Path),
    Glob(BuildGlob),
}

#[expect(clippy::disallowed_types, reason = "dependency API uses std String")]
pub(super) fn collect_files_or_exit(patterns: &[std::string::String]) -> CollectedFiles {
    collect_files(patterns).unwrap_or_else(|error| {
        eprintln!("{error}");
        std::process::exit(1);
    })
}

/// Collect `.vue` files from literal files, directories, and glob patterns.
#[expect(clippy::disallowed_types, reason = "dependency API uses std String")]
pub(super) fn collect_files<'a>(
    patterns: &'a [std::string::String],
) -> Result<CollectedFiles, InputError<'a>> {
    // Validate every literal before starting an expensive walk. A typo or an
    // unsupported file must not affect collection roots or scan other inputs.
    let inputs = patterns
        .iter()
        .filter(|pattern| !vize_carton::path::is_git_metadata_path(Path::new(pattern)))
        .map(|pattern| classify_input(pattern))
        .collect::<Result<Vec<_>, _>>()?;
    let mut files = Vec::new();
    let mut roots = Vec::new();

    for input in inputs {
        match input {
            BuildInput::File(path) => {
                files.push(path.to_path_buf());
                if let Some(parent) = path.parent() {
                    roots.push(parent.to_path_buf());
                }
            }
            BuildInput::Directory(root) => {
                roots.push(root.to_path_buf());
                collect_walked_files(root, None, &mut files);
            }
            BuildInput::Glob(pattern) => {
                let root = pattern.root();
                if root.is_dir() {
                    roots.push(root.to_path_buf());
                }
                collect_walked_files(root, Some(&pattern), &mut files);
            }
        }
    }

    files.sort();
    files.dedup();
    roots.sort();
    roots.dedup();
    let profiler = global_profiler();
    profiler.record_counter("cli.build.collect.input_patterns", patterns.len() as u64);
    profiler.record_counter("cli.build.collect.matched_files", files.len() as u64);
    Ok(CollectedFiles { files, roots })
}

fn classify_input(input: &str) -> Result<BuildInput<'_>, InputError<'_>> {
    let path = Path::new(input);
    if let Ok(metadata) = path.metadata() {
        if metadata.is_file() {
            return if is_build_source(path) {
                Ok(BuildInput::File(path))
            } else {
                Err(InputError::NonSourceFile { input })
            };
        }
        return if metadata.is_dir() {
            Ok(BuildInput::Directory(path))
        } else {
            Err(InputError::MissingLiteral { input })
        };
    }

    if contains_glob_metacharacter(input) {
        BuildGlob::new(input)
            .map(BuildInput::Glob)
            .map_err(|error| InputError::InvalidGlob { input, error })
    } else {
        Err(InputError::MissingLiteral { input })
    }
}

fn collect_walked_files(root: &Path, pattern: Option<&BuildGlob>, files: &mut Vec<PathBuf>) {
    if vize_carton::path::is_git_metadata_path(&vize_carton::path::canonicalize_non_verbatim(root))
    {
        return;
    }
    let mut walker = WalkBuilder::new(root);
    walker.filter_entry(|entry| !vize_carton::path::is_git_metadata_path(entry.path()));
    if pattern.is_some() {
        walker.hidden(false);
    }
    if let Some(max_depth) = pattern.and_then(BuildGlob::max_depth) {
        walker.max_depth(Some(max_depth));
    }

    let mut visited = 0;
    for entry in walker.build().flatten() {
        visited += 1;
        let path = entry.path();

        // The extension test is a string compare; `is_file` is a `stat`
        // system call, so it runs only for the few entries that are sources.
        if is_build_source(path)
            && path.is_file()
            && pattern.is_none_or(|pattern| pattern.matches(path))
        {
            files.push(path.to_path_buf());
        }
    }
    let profiler = global_profiler();
    profiler.record_counter("cli.build.collect.walk_roots", 1);
    profiler.record_counter("cli.build.collect.walk_entries", visited);
}

#[inline]
fn contains_glob_metacharacter(input: &str) -> bool {
    input.contains(GLOB_METACHARACTERS)
}

/// The kinds `vize build` compiles: SFCs and TSRX modules.
#[inline]
fn is_build_source(path: &Path) -> bool {
    use vize_shared_lib::dialect::FileKind;
    matches!(
        FileKind::of_path(path),
        Some(FileKind::Sfc | FileKind::Tsrx)
    )
}

#[cfg(test)]
mod tests;
