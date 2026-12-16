//! Discovering relative non-TS modules imported by a source file so they can be
//! mirrored into the virtual project, keeping TypeScript's module resolution
//! happy. Includes a lightweight byte-level scanner for `import`/`from`
//! specifiers.

use std::path::{Path, PathBuf};

use vize_carton::{FxHashSet, String as CompactString, ToCompactString, cstr};

use crate::batch::AUTHORED_VUE_TS_ALIAS_SENTINEL;

use super::{VirtualProject, build::mirrored_virtual_path};

mod probes;
mod resolution;
pub(super) use probes::PassthroughProbes;
use resolution::{is_file, resolve_relative_passthrough_module};

impl VirtualProject {
    /// Mirrored JavaScript the program has as a root. A declaration mirrored
    /// beside a file answers every import of it, and TypeScript's own include
    /// expansion drops the JavaScript of such a pair.
    pub(super) fn javascript_passthrough_files(&self) -> impl Iterator<Item = &Path> {
        self.passthrough_files
            .keys()
            .filter(|path| is_javascript_passthrough(path))
            .filter(|path| {
                declaration_sibling(path)
                    .is_none_or(|sibling| !self.passthrough_files.contains_key(&sibling))
            })
            .map(PathBuf::as_path)
    }
}

pub(super) fn collect_passthrough_modules(
    path: &Path,
    content: &str,
    project_root: &Path,
    virtual_root: &Path,
    probes: Option<&PassthroughProbes>,
) -> Vec<(PathBuf, PathBuf)> {
    let Some(dir) = path.parent() else {
        return Vec::new();
    };

    let mut seen = FxHashSet::default();
    let mut files = Vec::new();
    for specifier in extract_relative_module_specifiers(content) {
        let Some(original_path) = resolve_relative_passthrough_module(dir, &specifier, probes)
        else {
            continue;
        };
        let declaration_path = adjacent_declaration_path(&original_path, probes);
        for original_path in std::iter::once(original_path).chain(declaration_path) {
            let virtual_path = authored_collision_alias(
                dir,
                &specifier,
                &original_path,
                (project_root, virtual_root),
                probes,
            )
            .or_else(|| mirrored_virtual_path(project_root, virtual_root, &original_path).ok());
            if let Some(virtual_path) = virtual_path
                && seen.insert(virtual_path.clone())
            {
                files.push((virtual_path, original_path));
            }
        }
    }
    files
}

/// Relative JSON modules imported by a source file. TypeScript resolves JSON
/// only through an explicit `.json` specifier, so other specifiers are not
/// probed on disk.
pub(super) fn collect_relative_json_modules(path: &Path, content: &str) -> Vec<PathBuf> {
    let Some(dir) = path.parent() else {
        return Vec::new();
    };

    let mut files = extract_relative_module_specifiers(content)
        .into_iter()
        .filter(|specifier| is_json_specifier(specifier))
        .map(|specifier| dir.join(specifier.as_str()))
        .filter(|candidate| candidate.is_file())
        .map(|candidate| normalize_existing_path(&candidate))
        .collect::<Vec<_>>();
    files.sort();
    files.dedup();
    files
}

/// A relative import climbing above the app root cannot reach the JSON
/// mirrored under `__vize_external__` with its original spelling. External
/// importers already preserve their relative layout within that subtree.
pub(in crate::batch) fn rewrite_external_json_import(
    specifier: &str,
    source_dir: Option<&Path>,
    (project_root, virtual_root): (&Path, &Path),
) -> Option<CompactString> {
    if !is_relative_specifier(specifier) || !is_json_specifier(specifier) {
        return None;
    }
    let dir = source_dir?;
    if !dir.starts_with(project_root) {
        return None;
    }
    let target = dir.join(specifier);
    if !target.is_file() {
        return None;
    }
    let original = normalize_existing_path(&target);
    if original.starts_with(project_root) {
        return None;
    }
    let mirrored = super::external_mirror::external_mirror_path(virtual_root, &original).ok()?;
    let path = mirrored.to_str()?;
    #[cfg(windows)]
    let path = path.replace('\\', "/");
    Some(path.to_compact_string())
}

fn is_json_specifier(specifier: &str) -> bool {
    specifier
        .len()
        .checked_sub(".json".len())
        .and_then(|start| specifier.get(start..))
        .is_some_and(|extension| extension.eq_ignore_ascii_case(".json"))
}

fn authored_collision_alias(
    dir: &Path,
    specifier: &str,
    original: &Path,
    (project_root, virtual_root): (&Path, &Path),
    probes: Option<&PassthroughProbes>,
) -> Option<PathBuf> {
    let suffix = specifier
        .strip_suffix(".vue.tsx")
        .or_else(|| specifier.strip_suffix(".vue.ts"))?;
    let sfc = dir.join(cstr!("{suffix}.vue").as_str());
    if !is_file(probes, &sfc) {
        return None;
    }
    let name = original.file_name()?.to_str()?;
    let extension = if name.ends_with(".d.ts") {
        "d.ts"
    } else {
        original.extension()?.to_str()?
    };
    let base = dir.join(specifier);
    let parent = normalize_existing_path(base.parent()?);
    let name = base.file_name()?.to_str()?;
    let alias = parent.join(cstr!("{name}{AUTHORED_VUE_TS_ALIAS_SENTINEL}.{extension}").as_str());
    mirrored_virtual_path(project_root, virtual_root, &alias).ok()
}

fn extract_relative_module_specifiers(source: &str) -> Vec<CompactString> {
    let bytes = source.as_bytes();
    let len = bytes.len();
    let mut specifiers = Vec::new();
    let mut i = 0;

    while i < len {
        let Some(next) = memchr::memchr3(b'f', b'i', b'r', bytes.get(i..).unwrap_or_default())
        else {
            break;
        };
        i += next;
        let keyword_len = match bytes.get(i).copied() {
            Some(b'f') if matches_keyword(bytes, i, b"from") => 4,
            Some(b'i') if matches_keyword(bytes, i, b"import") => 6,
            Some(b'r') if matches_keyword(bytes, i, b"require") => 7,
            _ => {
                i += 1;
                continue;
            }
        };

        let mut j = i + keyword_len;
        while bytes.get(j).is_some_and(u8::is_ascii_whitespace) {
            j += 1;
        }
        if bytes.get(j) == Some(&b'(') {
            j += 1;
            while bytes.get(j).is_some_and(u8::is_ascii_whitespace) {
                j += 1;
            }
        }

        if let Some(&quote) = bytes.get(j).filter(|&&byte| byte == b'"' || byte == b'\'') {
            let start = j + 1;
            let mut k = start;
            while bytes.get(k).is_some_and(|&byte| byte != quote) {
                k += 1;
            }
            if k < len
                && let Some(specifier) = source.get(start..k)
            {
                if is_relative_specifier(specifier) {
                    specifiers.push(specifier.to_compact_string());
                }
                i = k + 1;
                continue;
            }
        }

        i += keyword_len;
    }

    specifiers
}

fn matches_keyword(bytes: &[u8], at: usize, keyword: &[u8]) -> bool {
    if bytes.get(at..at + keyword.len()) != Some(keyword) {
        return false;
    }
    let before_ok = !crate::text_scan::byte_before(bytes, at).is_some_and(is_identifier_byte);
    let after_ok = !bytes
        .get(at + keyword.len())
        .is_some_and(|&byte| is_identifier_byte(byte));
    before_ok && after_ok
}

fn is_identifier_byte(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'$'
}

fn is_relative_specifier(specifier: &str) -> bool {
    specifier.starts_with("./") || specifier.starts_with("../")
}

fn normalize_existing_path(path: &Path) -> PathBuf {
    vize_carton::path::canonicalize_non_verbatim(path)
}

fn adjacent_declaration_path(path: &Path, probes: Option<&PassthroughProbes>) -> Option<PathBuf> {
    let candidate = declaration_sibling(path)?;
    is_file(probes, &candidate).then(|| normalize_existing_path(&candidate))
}

fn declaration_sibling(path: &Path) -> Option<PathBuf> {
    let declaration_extension = match path.extension()?.to_str()? {
        "js" | "jsx" => "d.ts",
        "mjs" => "d.mts",
        "cjs" => "d.cts",
        _ => return None,
    };
    Some(path.with_extension(declaration_extension))
}

fn is_javascript_passthrough(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| matches!(extension, "js" | "jsx" | "mjs" | "cjs"))
}

#[cfg(test)]
mod root_tests;

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};

    use super::collect_passthrough_modules;

    /// Listing-backed probes must collect exactly what direct `stat`s do.
    fn collect_both(entry: &Path, root: &Path, virtual_root: &Path) -> Vec<(PathBuf, PathBuf)> {
        let content = std::fs::read_to_string(entry).unwrap();
        let direct = collect_passthrough_modules(entry, &content, root, virtual_root, None);
        let probes = super::PassthroughProbes::default();
        let listed =
            collect_passthrough_modules(entry, &content, root, virtual_root, Some(&probes));
        assert_eq!(listed, direct);
        direct
    }
    use vize_carton::cstr;

    fn unique_case_dir(name: &str) -> PathBuf {
        std::env::temp_dir().join(cstr!("vize-passthrough-{name}-{}", std::process::id()).as_str())
    }

    fn write(root: &Path, rel: &str, content: &str) -> PathBuf {
        let path = root.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, content).unwrap();
        path
    }

    #[test]
    fn collects_relative_js_and_json_modules() {
        let case_dir = unique_case_dir("js-json");
        let _ = std::fs::remove_dir_all(&case_dir);
        std::fs::create_dir_all(&case_dir).unwrap();
        let root = vize_carton::path::canonicalize_non_verbatim(&case_dir);
        let entry = write(
            &root,
            "lint/__tests__/rule.spec.ts",
            "import config from '../../.eslintrc.js'\nimport rule from '../rules/no-access-process'\nimport colors from '../../tokens/colors.json'\nconst runtime = require('../plugins/runtime.cjs')\n",
        );
        write(&root, ".eslintrc.js", "export default {}\n");
        write(
            &root,
            "lint/rules/no-access-process.js",
            "export default {}\n",
        );
        write(
            &root,
            "lint/plugins/runtime.cjs",
            "exports.runtime = true\n",
        );
        write(
            &root,
            "lint/plugins/runtime.d.cts",
            "export declare const runtime: true\n",
        );
        write(&root, "tokens/colors.json", "{}\n");
        let virtual_root = crate::batch::project_virtual_root(&root);

        let mut files = collect_both(&entry, &root, &virtual_root);
        files.sort();

        assert_eq!(
            files
                .into_iter()
                .map(|(virtual_path, original_path)| {
                    (
                        virtual_path
                            .strip_prefix(&virtual_root)
                            .unwrap()
                            .to_path_buf(),
                        original_path.strip_prefix(&root).unwrap().to_path_buf(),
                    )
                })
                .collect::<Vec<_>>(),
            vec![
                (PathBuf::from(".eslintrc.js"), PathBuf::from(".eslintrc.js")),
                (
                    PathBuf::from("lint/plugins/runtime.cjs"),
                    PathBuf::from("lint/plugins/runtime.cjs"),
                ),
                (
                    PathBuf::from("lint/plugins/runtime.d.cts"),
                    PathBuf::from("lint/plugins/runtime.d.cts"),
                ),
                (
                    PathBuf::from("lint/rules/no-access-process.js"),
                    PathBuf::from("lint/rules/no-access-process.js"),
                ),
                (
                    PathBuf::from("tokens/colors.json"),
                    PathBuf::from("tokens/colors.json"),
                ),
            ]
        );

        let _ = std::fs::remove_dir_all(&case_dir);
    }

    #[test]
    fn collects_only_explicit_relative_json_modules() {
        let case_dir = unique_case_dir("json-only");
        let _ = std::fs::remove_dir_all(&case_dir);
        std::fs::create_dir_all(&case_dir).unwrap();
        let root = vize_carton::path::canonicalize_non_verbatim(&case_dir);
        // `./tokens` and `./theme` name JSON files only without the extension,
        // which TypeScript does not resolve to JSON.
        let entry = write(
            &root,
            "src/index.ts",
            "import colors from './tokens/colors.json'\nimport again from './tokens/colors.json'\nimport sizes from '../sizes.JSON'\nimport tokens from './tokens'\nimport theme from './theme'\nimport missing from './missing.json'\nimport pkg from 'pkg/data.json'\n",
        );
        write(&root, "src/tokens/colors.json", "{}\n");
        write(&root, "src/tokens/index.json", "{}\n");
        write(&root, "src/theme.json", "{}\n");
        write(&root, "sizes.JSON", "{}\n");

        let files =
            super::collect_relative_json_modules(&entry, &std::fs::read_to_string(&entry).unwrap());

        assert_eq!(
            files
                .iter()
                .map(|path| path.strip_prefix(&root).unwrap())
                .collect::<Vec<_>>(),
            vec![Path::new("sizes.JSON"), Path::new("src/tokens/colors.json")]
        );

        let _ = std::fs::remove_dir_all(&case_dir);
    }

    #[test]
    fn collects_adjacent_declaration_for_relative_js_module() {
        let case_dir = unique_case_dir("js-adjacent-dts");
        let _ = std::fs::remove_dir_all(&case_dir);
        std::fs::create_dir_all(&case_dir).unwrap();
        let root = vize_carton::path::canonicalize_non_verbatim(&case_dir);
        let entry = write(
            &root,
            "src/main.ts",
            "import { tokens } from './styles/tokens'\nvoid tokens\n",
        );
        write(&root, "src/styles/tokens.js", "export const tokens = {}\n");
        write(
            &root,
            "src/styles/tokens.d.ts",
            "export declare const tokens: Record<string, string>\n",
        );
        let virtual_root = crate::batch::project_virtual_root(&root);

        let mut files = collect_both(&entry, &root, &virtual_root);
        files.sort();

        assert_eq!(
            files
                .into_iter()
                .map(|(virtual_path, original_path)| {
                    (
                        virtual_path
                            .strip_prefix(&virtual_root)
                            .unwrap()
                            .to_path_buf(),
                        original_path.strip_prefix(&root).unwrap().to_path_buf(),
                    )
                })
                .collect::<Vec<_>>(),
            vec![
                (
                    PathBuf::from("src/styles/tokens.d.ts"),
                    PathBuf::from("src/styles/tokens.d.ts"),
                ),
                (
                    PathBuf::from("src/styles/tokens.js"),
                    PathBuf::from("src/styles/tokens.js"),
                ),
            ]
        );

        let _ = std::fs::remove_dir_all(&case_dir);
    }
}

#[cfg(test)]
mod passthrough_tests {
    use std::path::{Path, PathBuf};

    use vize_carton::cstr;

    use super::collect_passthrough_modules;

    /// Listing-backed probes must collect exactly what direct `stat`s do.
    fn collect_both(entry: &Path, root: &Path, virtual_root: &Path) -> Vec<(PathBuf, PathBuf)> {
        let content = std::fs::read_to_string(entry).unwrap();
        let direct = collect_passthrough_modules(entry, &content, root, virtual_root, None);
        let probes = super::PassthroughProbes::default();
        let listed =
            collect_passthrough_modules(entry, &content, root, virtual_root, Some(&probes));
        assert_eq!(listed, direct);
        direct
    }

    fn unique_case_dir(name: &str) -> PathBuf {
        std::env::temp_dir().join(cstr!("vize-passthrough-{name}-{}", std::process::id()).as_str())
    }

    fn write(root: &Path, rel: &str, content: &str) -> PathBuf {
        let path = root.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, content).unwrap();
        path
    }

    /// The declaration keeps its authored identity (#11496); a mirror copy
    /// would detach it from its own relative imports.
    #[test]
    fn explicit_ts_relative_import_of_a_declaration_is_not_copied() {
        let case_dir = unique_case_dir("explicit-ts-declaration");
        let _ = std::fs::remove_dir_all(&case_dir);
        std::fs::create_dir_all(&case_dir).unwrap();
        let root = vize_carton::path::canonicalize_non_verbatim(&case_dir);
        let entry = write(
            &root,
            ".nuxt/types/i18n-plugin.d.ts",
            "import type { ComposerCustomProperties } from '../../node_modules/@nuxtjs/i18n/dist/runtime/types.ts'\nexport {}\n",
        );
        write(
            &root,
            "node_modules/@nuxtjs/i18n/dist/runtime/types.d.ts",
            "export interface ComposerCustomProperties {}\n",
        );
        let virtual_root = crate::batch::project_virtual_root(&root);

        let files = collect_both(&entry, &root, &virtual_root);

        assert_eq!(files, Vec::new());
        assert_eq!(
            crate::batch::virtual_project::dependency_scan::resolve_dependency(
                "../../node_modules/@nuxtjs/i18n/dist/runtime/types.ts",
                entry.parent().unwrap(),
                &root,
                &[],
            )
            .map(|path| vize_carton::path::canonicalize_non_verbatim(&path)),
            Some(root.join("node_modules/@nuxtjs/i18n/dist/runtime/types.d.ts"))
        );

        let _ = std::fs::remove_dir_all(&case_dir);
    }
}
