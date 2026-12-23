//! TypeScript-compatible probing for relative modules copied into the mirror.

use std::path::{Path, PathBuf};

use vize_carton::cstr;

use super::PassthroughProbes;

const PASSTHROUGH_EXTENSIONS: &[&str] = &["js", "jsx", "mjs", "cjs", "json"];
const TYPESCRIPT_EXTENSIONS: &[&str] = &["ts", "tsx", "d.ts", "js", "jsx"];
const PACKAGE_ENTRY_FIELDS: &[&str] = &["types", "typings", "main"];

pub(super) fn resolve_relative_passthrough_module(
    dir: &Path,
    specifier: &str,
    probes: Option<&PassthroughProbes>,
) -> Option<PathBuf> {
    let base = vize_carton::typescript_ownership::join_specifier(dir, specifier);
    // Without its SFC, a .vue import names a declaration; it keeps its
    // authored identity so its own relative imports still resolve.
    if specifier.ends_with(".vue") && !is_file(probes, &base) {
        return None;
    }
    if let Some((stripped, extensions)) = explicit_typescript_substitution(&base, specifier) {
        if let Some(path) = first_existing_with_extensions(&stripped, extensions, probes) {
            if is_declaration(&path) {
                return None;
            }
            return Some(path);
        }
        if let Some(path) = first_existing_with_extensions(&base, TYPESCRIPT_EXTENSIONS, probes) {
            return Some(path);
        }
        return first_existing_directory_module(&base, TYPESCRIPT_EXTENSIONS, probes);
    }
    if specifier_has_passthrough_extension(specifier) && is_file(probes, &base) {
        return Some(normalize_existing_path(&base, probes));
    }
    first_existing_with_extensions(&base, PASSTHROUGH_EXTENSIONS, probes)
        .or_else(|| first_existing_directory_module(&base, PASSTHROUGH_EXTENSIONS, probes))
}

/// `path.is_file()`, through the build's shared listings when it has them.
pub(super) fn is_file(probes: Option<&PassthroughProbes>, path: &Path) -> bool {
    probes.map_or_else(|| path.is_file(), |probes| probes.is_file(path))
}

fn is_declaration(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| {
            name.ends_with(".d.ts") || name.ends_with(".d.mts") || name.ends_with(".d.cts")
        })
}

fn explicit_typescript_substitution<'a>(
    base: &Path,
    specifier: &str,
) -> Option<(PathBuf, &'a [&'a str])> {
    let (suffix, extensions): (&str, &[&str]) = if specifier.ends_with(".vue.tsx") {
        (".tsx", &["tsx", "ts", "d.ts", "jsx", "js"])
    } else if specifier.ends_with(".vue.ts") {
        (".ts", &["ts", "tsx", "d.ts", "js", "jsx"])
    } else {
        return None;
    };
    let name = base.file_name()?.to_str()?;
    Some((base.with_file_name(name.strip_suffix(suffix)?), extensions))
}

fn first_existing_with_extensions(
    base: &Path,
    extensions: &[&str],
    probes: Option<&PassthroughProbes>,
) -> Option<PathBuf> {
    extensions
        .iter()
        .map(|extension| append_extension(base, extension))
        .find(|candidate| is_file(probes, candidate))
        .map(|candidate| normalize_existing_path(&candidate, probes))
}

fn first_existing_index(
    base: &Path,
    extensions: &[&str],
    probes: Option<&PassthroughProbes>,
) -> Option<PathBuf> {
    extensions
        .iter()
        .map(|extension| base.join(cstr!("index.{extension}").as_str()))
        .find(|candidate| is_file(probes, candidate))
        .map(|candidate| normalize_existing_path(&candidate, probes))
}

fn first_existing_directory_module(
    base: &Path,
    extensions: &[&str],
    probes: Option<&PassthroughProbes>,
) -> Option<PathBuf> {
    package_entry(base, extensions, probes)
        .or_else(|| first_existing_index(base, extensions, probes))
}

fn package_entry(
    base: &Path,
    extensions: &[&str],
    probes: Option<&PassthroughProbes>,
) -> Option<PathBuf> {
    let manifest_path = base.join("package.json");
    if probes.is_some_and(|probes| !probes.may_exist(&manifest_path)) {
        return None;
    }
    let manifest = std::fs::read_to_string(manifest_path).ok()?;
    let package: serde_json::Value = serde_json::from_str(&manifest).ok()?;
    for field in PACKAGE_ENTRY_FIELDS {
        let Some(relative) = package.get(field).and_then(serde_json::Value::as_str) else {
            continue;
        };
        let target = base.join(relative);
        if let Some(resolved) = resolve_package_target(&target, extensions, probes) {
            return Some(resolved);
        }
    }
    None
}

fn resolve_package_target(
    target: &Path,
    extensions: &[&str],
    probes: Option<&PassthroughProbes>,
) -> Option<PathBuf> {
    let substituted = target
        .file_name()
        .and_then(|name| name.to_str())
        .and_then(|name| {
            [".js", ".jsx"]
                .into_iter()
                .find_map(|suffix| name.strip_suffix(suffix))
        })
        .map(|name| target.with_file_name(name))
        .and_then(|base| first_existing_with_extensions(&base, extensions, probes));
    substituted
        .or_else(|| is_file(probes, target).then(|| normalize_existing_path(target, probes)))
        .or_else(|| first_existing_with_extensions(target, extensions, probes))
        .or_else(|| first_existing_index(target, extensions, probes))
}

fn append_extension(base: &Path, extension: &str) -> PathBuf {
    match base.file_name().and_then(|name| name.to_str()) {
        Some(name) => base.with_file_name(cstr!("{name}.{extension}")),
        None => base.to_path_buf(),
    }
}

fn specifier_has_passthrough_extension(specifier: &str) -> bool {
    PASSTHROUGH_EXTENSIONS
        .iter()
        .any(|extension| specifier.ends_with(cstr!(".{extension}").as_str()))
}

fn normalize_existing_path(path: &Path, probes: Option<&PassthroughProbes>) -> PathBuf {
    match probes {
        Some(probes) => probes.linked_sources.identity(path),
        None => vize_carton::path::canonicalize_non_verbatim(path),
    }
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::{PassthroughProbes, resolve_relative_passthrough_module};

    /// Listing-backed probes must resolve exactly what direct `stat`s do.
    fn resolve_both(root: &Path, specifier: &str) -> Option<std::path::PathBuf> {
        let direct = resolve_relative_passthrough_module(root, specifier, None);
        let probes = PassthroughProbes::default();
        let listed = resolve_relative_passthrough_module(root, specifier, Some(&probes));
        assert_eq!(listed, direct, "{specifier}");
        direct
    }

    #[test]
    fn explicit_vue_ts_uses_typescript_candidate_order() {
        let case = tempfile::tempdir().expect("temp project");
        let root = &std::fs::canonicalize(case.path()).unwrap();
        for path in [
            "Direct.vue.ts",
            "Direct.vue.tsx",
            "Direct.vue.d.ts",
            "Typed.vue.d.ts",
            "Direct.vue.js",
            "Direct.vue.jsx",
            "Full.vue.ts.d.ts",
            "Directory.vue.ts/index.ts",
            "Packaged.vue.ts/types.d.ts",
            "Main.vue.ts/entry.d.ts",
            "Main.vue.ts/entry.js",
        ] {
            let path = root.join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, "export {}\n").unwrap();
        }
        std::fs::write(
            root.join("Packaged.vue.ts/package.json"),
            r#"{"types":"./types.d.ts"}"#,
        )
        .unwrap();
        std::fs::write(
            root.join("Main.vue.ts/package.json"),
            r#"{"main":"./entry.js"}"#,
        )
        .unwrap();

        let resolve = |specifier| {
            resolve_both(root, specifier)
                .unwrap()
                .strip_prefix(root)
                .unwrap()
                .to_path_buf()
        };
        assert_eq!(resolve("./Direct.vue.ts"), Path::new("Direct.vue.ts"));
        assert_eq!(resolve_both(root, "./Typed.vue.ts"), None);
        assert_eq!(resolve("./Full.vue.ts"), Path::new("Full.vue.ts.d.ts"));
        assert_eq!(
            resolve("./Directory.vue.ts"),
            Path::new("Directory.vue.ts/index.ts")
        );
        assert_eq!(
            resolve("./Packaged.vue.ts"),
            Path::new("Packaged.vue.ts/types.d.ts")
        );
        assert_eq!(
            resolve("./Main.vue.ts"),
            Path::new("Main.vue.ts/entry.d.ts")
        );
    }

    #[test]
    fn explicit_vue_tsx_prefers_tsx_then_ts() {
        let case = tempfile::tempdir().expect("temp project");
        let root = &std::fs::canonicalize(case.path()).unwrap();
        std::fs::write(root.join("Component.vue.ts"), "export {}\n").unwrap();
        std::fs::write(root.join("Component.vue.tsx"), "export {}\n").unwrap();

        let resolved = resolve_both(root, "./Component.vue.tsx").unwrap();
        assert!(resolved.ends_with("Component.vue.tsx"));
    }

    /// #11496: these declarations keep their authored identity, so the mirror
    /// must not hold a detached copy of them.
    #[test]
    fn substituted_declarations_are_not_passthrough_modules() {
        let case = tempfile::tempdir().expect("temp project");
        let root = &std::fs::canonicalize(case.path()).unwrap();
        for path in [
            "runtime/types.d.ts",
            "runtime/view.d.ts",
            "runtime/module.d.mts",
            "runtime/common.d.cts",
            "runtime/Foo.vue.d.ts",
        ] {
            let path = root.join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, "export {}\n").unwrap();
        }

        for specifier in [
            "./runtime/types.ts",
            "./runtime/view.tsx",
            "./runtime/module.mts",
            "./runtime/common.cts",
            "./runtime/Foo.vue",
        ] {
            assert_eq!(resolve_both(root, specifier), None, "{specifier}");
        }
    }
}
