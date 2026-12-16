//! Path and JSONC utilities for tsconfig handling: resolving `extends` targets,
//! lexical path normalization, re-anchoring `paths` aliases, and a minimal
//! JSON-with-comments parser used to read user tsconfigs.

use std::path::{Path, PathBuf};

use super::{CompilerConfigHost, ExportSelection, ExportTarget};
use crate::String as CompactString;
use serde_json::Value;

pub fn resolve_extended_tsconfig_path<H: CompilerConfigHost + ?Sized>(
    tsconfig_path: &Path,
    extends: &str,
    host: &H,
) -> Option<PathBuf> {
    resolve_extended_tsconfig_path_uncached(tsconfig_path, extends, host, &mut |_| {})
}

pub fn resolve_extended_tsconfig_path_with_dependencies<H: CompilerConfigHost + ?Sized>(
    tsconfig_path: &Path,
    extends: &str,
    host: &H,
    dependencies: &mut Vec<PathBuf>,
) -> Option<PathBuf> {
    resolve_extended_tsconfig_path_uncached(tsconfig_path, extends, host, &mut |path| {
        dependencies.push(path.to_path_buf())
    })
}

fn resolve_extended_tsconfig_path_uncached<H: CompilerConfigHost + ?Sized>(
    tsconfig_path: &Path,
    extends: &str,
    host: &H,
    observe: &mut impl FnMut(&Path),
) -> Option<PathBuf> {
    let base_dir = tsconfig_path.parent().unwrap_or(Path::new("."));
    let extends_path = Path::new(extends);
    if !(extends_path.is_absolute()
        || extends.starts_with("./")
        || extends.starts_with("../")
        || extends == "."
        || extends == "..")
    {
        // Bare specifier (`@vue/tsconfig/tsconfig.dom.json`): resolved like a
        // Node import, walking ancestor `node_modules` directories from the
        // extending config.
        return resolve_package_tsconfig_path(base_dir, extends, host, observe);
    }

    let base = if extends_path.is_absolute() {
        extends_path.to_path_buf()
    } else {
        base_dir.join(extends_path)
    };

    tsconfig_path_candidates(base)
        .into_iter()
        .map(|candidate| normalize_path_lexically(&candidate))
        .find(|candidate| {
            observe(candidate);
            host.observe(candidate);
            candidate.is_file()
        })
}

fn resolve_package_tsconfig_path<H: CompilerConfigHost + ?Sized>(
    base_dir: &Path,
    extends: &str,
    host: &H,
    observe: &mut impl FnMut(&Path),
) -> Option<PathBuf> {
    let (package, subpath) = split_package_specifier(extends)?;
    let mut current = Some(base_dir);
    while let Some(dir) = current {
        let package_root = dir.join("node_modules").join(package);
        let package_json = package_root.join("package.json");
        observe(&package_json);
        let manifest = host.read_extends_package(&package_json);
        if let Some(exports) = manifest.as_ref().and_then(|value| value.exports.as_ref()) {
            // tsconfig extends uses TypeScript's require lookup. A selected
            // export never falls back to a same-named physical config.
            let (target, capture) = config_export(exports, subpath)?;
            let selection = target.select(
                &|key| matches!(key, "types" | "require" | "node"),
                &mut |target| {
                    let relative = target.strip_prefix("./")?;
                    let expanded;
                    let relative = if let Some(capture) = capture {
                        expanded = relative.replace('*', capture);
                        expanded.as_str()
                    } else {
                        relative
                    };
                    if !relative.ends_with(".json")
                        || relative.contains(['\\', ':'])
                        || relative.split('/').any(|part| {
                            matches!(part, "" | "." | "..")
                                || part.eq_ignore_ascii_case("node_modules")
                        })
                    {
                        return None;
                    }
                    let path = package_root.join(relative);
                    observe(&path);
                    host.observe(&path);
                    path.is_file()
                        .then(|| crate::path::canonicalize_non_verbatim(&path))
                },
            );
            return match selection {
                Some(ExportSelection::Path(path)) => Some(path),
                Some(ExportSelection::Excluded) | None => None,
            };
        }
        let from_package_json = manifest
            .as_ref()
            .filter(|_| subpath.is_none())
            .and_then(|value| value.tsconfig.as_ref())
            .and_then(Value::as_str)
            .map(|target| package_root.join(target));
        let base = subpath.map_or_else(
            || package_root.join("tsconfig.json"),
            |subpath| package_root.join(subpath),
        );
        if let Some(found) = from_package_json
            .into_iter()
            .flat_map(tsconfig_path_candidates)
            .chain(tsconfig_path_candidates(base))
            .map(|candidate| normalize_path_lexically(&candidate))
            .find(|candidate| {
                observe(candidate);
                host.observe(candidate);
                candidate.is_file()
            })
        {
            // Resolve through the link before returning. A bare specifier goes
            // through Node resolution, which follows symlinks unless
            // `preserveSymlinks` is set, so the config's own directory — the
            // anchor for every relative option it declares — is the real one,
            // not the `node_modules` entry that pointed at it. Under pnpm those
            // differ for every workspace package: rebasing a relative
            // `typeRoots` against `<pkg>/node_modules/<dep>/...` walked back out
            // through `node_modules` and produced `node_modules/node_modules/
            // @types`, a directory that cannot exist, and the resulting TS2688
            // is a global failure that suppresses every per-file diagnostic
            // (#4425).
            return Some(crate::path::canonicalize_non_verbatim(&found));
        }
        current = dir.parent();
    }
    None
}

/// Root shorthand and exact keys precede patterns. Among matching patterns
/// TypeScript prefers the longest prefix, then the longest suffix.
fn config_export<'a, 'b>(
    exports: &'a ExportTarget,
    subpath: Option<&'b str>,
) -> Option<(&'a ExportTarget, Option<&'b str>)> {
    let ExportTarget::Object(map) = exports else {
        return subpath.is_none().then_some((exports, None));
    };
    let Some(subpath) = subpath else {
        if map.iter().any(|(key, _)| key.starts_with('.')) {
            let (_, target) = map.iter().find(|(key, _)| key == ".")?;
            return Some((target, None));
        }
        return Some((exports, None));
    };
    if let Some((_, exact)) = map
        .iter()
        .find(|(key, _)| key.strip_prefix("./") == Some(subpath))
    {
        return Some((exact, None));
    }
    map.iter()
        .filter_map(|(key, target)| {
            let (prefix, suffix) = key.strip_prefix("./")?.split_once('*')?;
            if suffix.contains('*') {
                return None;
            }
            let capture = subpath.strip_prefix(prefix)?.strip_suffix(suffix)?;
            Some(((prefix.len(), suffix.len()), target, capture))
        })
        .max_by_key(|(specificity, _, _)| *specificity)
        .map(|(_, target, capture)| (target, Some(capture)))
}

fn split_package_specifier(extends: &str) -> Option<(&str, Option<&str>)> {
    let first = extends.split('/').next()?;
    if first.is_empty() {
        return None;
    }
    if first.starts_with('@') {
        let name = extends.get(first.len() + 1..)?.split('/').next()?;
        if name.is_empty() {
            return None;
        }
        let package_len = first.len() + 1 + name.len();
        return Some((
            extends.get(..package_len)?,
            extends
                .get(package_len + 1..)
                .filter(|path| !path.is_empty()),
        ));
    }
    Some((
        first,
        extends
            .get(first.len() + 1..)
            .filter(|path| !path.is_empty()),
    ))
}

fn tsconfig_path_candidates(base: PathBuf) -> Vec<PathBuf> {
    // A dot in the stem (tsconfig.web) is not a JSON suffix. Preserve the
    // authored name when probing tsconfig.web.json.
    if base.extension().is_some_and(|ext| ext == "json") {
        return vec![base];
    }

    vec![
        base.clone(),
        base.with_added_extension("json"),
        base.join("tsconfig.json"),
    ]
}

pub fn normalize_tsconfig_path_target(
    base_dir: &Path,
    project_root: &Path,
    target: &str,
) -> CompactString {
    let normalized = normalize_path_lexically(&base_dir.join(target));
    if let Ok(relative) = normalized.strip_prefix(project_root) {
        return path_to_tsconfig_target(relative);
    }
    path_to_tsconfig_target(&normalized)
}

fn path_to_tsconfig_target(path: &Path) -> CompactString {
    path.to_string_lossy().replace('\\', "/").into()
}

pub fn normalize_path_lexically(path: &Path) -> PathBuf {
    // Removing resolved components and repeated separators never lengthens a
    // path; unresolved parents retain their original depth in the same buffer.
    let mut normalized = PathBuf::with_capacity(path.as_os_str().len());
    for component in path.components() {
        match component {
            std::path::Component::CurDir => {}
            std::path::Component::ParentDir => {
                if matches!(
                    normalized.components().next_back(),
                    Some(std::path::Component::Normal(_))
                ) {
                    normalized.pop();
                } else if !normalized.has_root() {
                    normalized.push(component.as_os_str());
                }
            }
            _ => normalized.push(component.as_os_str()),
        }
    }
    normalized
}

pub fn parse_jsonc_value(content: &str) -> serde_json::Result<Value> {
    let content = content.strip_prefix('\u{feff}').unwrap_or(content);
    let stripped = strip_json_comments(content);
    let normalized = strip_trailing_commas(&stripped);
    serde_json::from_str(&normalized)
}

pub fn strip_json_comments(content: &str) -> CompactString {
    let mut output = CompactString::with_capacity(content.len());
    let mut chars = content.chars().peekable();
    let mut in_string = false;
    let mut escaped = false;
    let mut line_comment = false;
    let mut block_comment = false;

    while let Some(ch) = chars.next() {
        if line_comment {
            if ch == '\n' {
                line_comment = false;
                output.push('\n');
            }
            continue;
        }

        if block_comment {
            if ch == '*' && chars.peek() == Some(&'/') {
                let _ = chars.next();
                block_comment = false;
            } else if ch == '\n' {
                output.push('\n');
            }
            continue;
        }

        if in_string {
            output.push(ch);
            if escaped {
                escaped = false;
            } else if ch == '\\' {
                escaped = true;
            } else if ch == '"' {
                in_string = false;
            }
            continue;
        }

        if ch == '"' {
            in_string = true;
            output.push(ch);
            continue;
        }

        if ch == '/' && chars.peek() == Some(&'/') {
            let _ = chars.next();
            line_comment = true;
            continue;
        }

        if ch == '/' && chars.peek() == Some(&'*') {
            let _ = chars.next();
            block_comment = true;
            continue;
        }

        output.push(ch);
    }

    output
}

pub(super) fn strip_trailing_commas(content: &str) -> CompactString {
    let mut output = CompactString::with_capacity(content.len());
    let chars: Vec<char> = content.chars().collect();
    let mut index = 0usize;
    let mut in_string = false;
    let mut escaped = false;

    while let Some(&ch) = chars.get(index) {
        if in_string {
            output.push(ch);
            if escaped {
                escaped = false;
            } else if ch == '\\' {
                escaped = true;
            } else if ch == '"' {
                in_string = false;
            }
            index += 1;
            continue;
        }

        if ch == '"' {
            in_string = true;
            output.push(ch);
            index += 1;
            continue;
        }

        if ch == ',' {
            let mut lookahead = index + 1;
            while chars
                .get(lookahead)
                .is_some_and(|next| next.is_whitespace())
            {
                lookahead += 1;
            }
            if chars
                .get(lookahead)
                .is_some_and(|next| matches!(next, '}' | ']'))
            {
                index += 1;
                continue;
            }
        }

        output.push(ch);
        index += 1;
    }

    output
}

#[cfg(test)]
mod lexical_normalization_tests {
    use super::normalize_path_lexically;
    use std::path::{Path, PathBuf};

    #[test]
    fn unresolved_parent_depth_is_preserved() {
        for (input, expected) in [
            ("", ""),
            (".", ""),
            ("a/b/../c/./file.ts", "a/c/file.ts"),
            ("../../package.json", "../../package.json"),
            ("../../../package.json", "../../../package.json"),
            ("a/../../../package.json", "../../package.json"),
            ("../a/../../package.json", "../../package.json"),
            ("a/../../b/../package.json", "../package.json"),
            ("../a/..", ".."),
            ("a/..", ""),
        ] {
            let actual = normalize_path_lexically(Path::new(input));
            assert_eq!(actual, PathBuf::from(expected), "normalizing {input}");
            assert_eq!(
                normalize_path_lexically(&actual),
                actual,
                "idempotence for {input}"
            );
        }
    }

    #[test]
    fn parent_traversal_cannot_cross_a_root() {
        for (input, expected) in [
            ("/../package.json", "/package.json"),
            ("/../../package.json", "/package.json"),
            ("/a/../../../package.json", "/package.json"),
            ("/a/../../b/../package.json", "/package.json"),
            ("/a/..", "/"),
        ] {
            let actual = normalize_path_lexically(Path::new(input));
            assert_eq!(actual, PathBuf::from(expected), "normalizing {input}");
            assert_eq!(
                normalize_path_lexically(&actual),
                actual,
                "idempotence for {input}"
            );
        }
    }

    #[cfg(windows)]
    #[test]
    fn windows_drive_relative_and_rooted_prefixes_keep_distinct_boundaries() {
        for (input, expected) in [
            (r"C:..\..\package.json", r"C:..\..\package.json"),
            (r"C:folder\..\..\package.json", r"C:..\package.json"),
            (r"C:folder\..\..\..\package.json", r"C:..\..\package.json"),
            (r"C:\..\..\package.json", r"C:\package.json"),
            (r"\..\..\package.json", r"\package.json"),
            (
                r"\\server\share\..\..\package.json",
                r"\\server\share\package.json",
            ),
            (
                r"\\?\UNC\server\share\..\..\package.json",
                r"\\?\UNC\server\share\package.json",
            ),
            (r"\\?\C:\folder\..\..\package.json", r"\\?\C:\package.json"),
            (r"\\.\C:\folder\..\..\package.json", r"\\.\C:\package.json"),
        ] {
            let actual = normalize_path_lexically(Path::new(input));
            assert_eq!(actual, PathBuf::from(expected), "normalizing {input}");
            assert_eq!(
                normalize_path_lexically(&actual),
                actual,
                "idempotence for {input}"
            );
        }
    }
}
