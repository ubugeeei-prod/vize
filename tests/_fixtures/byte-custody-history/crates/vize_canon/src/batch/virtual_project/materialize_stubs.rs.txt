//! Writing the program-wide ambient stub files of the virtual project:
//! framework-provided globals, external module augmentations, the `.vue` module
//! marker, and the shared helper preamble.
//!
//! These are the parts of the materialized tree that no source file maps to, so
//! they are kept apart from [`super::materialize`], which owns the mirrored
//! source tree itself.

use serde_json::Value;
use vize_carton::String as CompactString;

use crate::batch::error::CorsaResult;
use crate::batch::materialize_fs::{ensure_dir, write_if_changed};

use super::{
    AUTO_IMPORT_STUBS_FILE, MODULE_AUGMENTATION_STUB_PREFIX, MODULE_AUGMENTATION_STUBS_FILE,
    VUE_MODULE_STUBS_FILE, VirtualProject,
};

impl VirtualProject {
    pub(super) fn write_auto_import_stubs(&self) -> CorsaResult<()> {
        if !self.has_global_auto_import_stubs() {
            return Ok(());
        }

        let capacity = self
            .virtual_ts_options
            .auto_import_stubs
            .iter()
            .filter(|stub| !is_module_augmentation_stub(stub))
            .fold(64usize, |acc, stub| acc + stub.len() + 1);
        let mut content = CompactString::with_capacity(capacity);
        content.push_str("// @ts-nocheck\n");
        content.push_str("// Framework-provided globals for the virtual project.\n");
        for stub in self.script_global_stubs() {
            self.push_mirrored_stub(&mut content, stub);
            content.push('\n');
        }

        write_if_changed(
            &self.virtual_root.join(AUTO_IMPORT_STUBS_FILE),
            content.as_bytes(),
        )?;
        Ok(())
    }

    pub(super) fn write_module_augmentation_stubs(&self) -> CorsaResult<()> {
        if !self.has_module_augmentation_stubs() {
            return Ok(());
        }

        let capacity = self
            .virtual_ts_options
            .auto_import_stubs
            .iter()
            .filter(|stub| is_module_augmentation_stub(stub))
            .fold(96usize, |acc, stub| acc + stub.len() + 1);
        let mut content = CompactString::with_capacity(capacity);
        content.push_str("// @ts-nocheck\n");
        content.push_str("// External module augmentations for resolved framework packages.\n");
        content.push_str("export {};\n");
        for stub in &self.virtual_ts_options.auto_import_stubs {
            if !is_module_augmentation_stub(stub) {
                continue;
            }
            self.push_mirrored_stub(
                &mut content,
                stub.trim_start_matches(MODULE_AUGMENTATION_STUB_PREFIX),
            );
            content.push('\n');
        }
        for declaration in self.global_augmentation_declarations() {
            content.push_str("declare global {\n  ");
            self.push_mirrored_stub(&mut content, declaration);
            content.push_str("\n}\n");
        }

        write_if_changed(
            &self.virtual_root.join(MODULE_AUGMENTATION_STUBS_FILE),
            content.as_bytes(),
        )?;
        Ok(())
    }

    /// `mirrored` lists every file the mirror keeps, including those of other
    /// open editor hosts: they share this one file.
    pub(super) fn write_vue_module_stubs<'a>(
        &self,
        mirrored: impl IntoIterator<Item = &'a std::path::PathBuf>,
    ) -> CorsaResult<()> {
        let mut content =
            CompactString::from("// Vue SFC modules resolve through materialized .vue.ts files.\n");
        if mirrored
            .into_iter()
            .any(|path| super::jsx_codegen::is_lowered_javascript_path(path))
        {
            content.push_str(&super::jsx_codegen::javascript_helpers_declaration());
        }
        write_if_changed(
            &self.virtual_root.join(VUE_MODULE_STUBS_FILE),
            content.as_bytes(),
        )?;
        Ok(())
    }

    /// Write the shared ambient helpers file. The generated `.vue.ts` modules
    /// hoist their common preamble (ImportMeta augmentation, type helpers,
    /// compiler-macro signatures) into this single program-wide declaration.
    pub(super) fn write_shared_helpers(&self) -> CorsaResult<()> {
        let mut content = CompactString::default();
        if self.needs_vue_jsx_reference() {
            content.push_str("/// <reference types=\"vue/jsx\" />\n");
        }
        content.push_str(self.shared_helpers_preamble());
        let path = self.shared_helpers_path();
        if let Some(parent) = path.parent() {
            ensure_dir(parent)?;
        }
        write_if_changed(&path, content.as_bytes())?;
        Ok(())
    }

    fn needs_vue_jsx_reference(&self) -> bool {
        if self.needs_vue_jsx_compiler_options() {
            return true;
        }
        let Ok(options) = self.load_compiler_options(self.resolved_tsconfig_path().as_deref())
        else {
            return false;
        };
        options
            .get("jsxImportSource")
            .and_then(Value::as_str)
            .is_some_and(|source| source == "vue")
            || options
                .get("types")
                .and_then(Value::as_array)
                .is_some_and(|types| {
                    types
                        .iter()
                        .any(|entry| entry.as_str().is_some_and(|entry| entry == "vue/jsx"))
                })
    }

    pub(super) fn has_global_auto_import_stubs(&self) -> bool {
        self.script_global_stubs().next().is_some()
    }

    pub(super) fn has_module_augmentation_stubs(&self) -> bool {
        self.virtual_ts_options
            .auto_import_stubs
            .iter()
            .any(|stub| is_module_augmentation_stub(stub))
            || self.global_augmentation_declarations().next().is_some()
    }

    /// The stubs the script-global auto-import file declares.
    fn script_global_stubs(&self) -> impl Iterator<Item = &str> {
        self.virtual_ts_options
            .auto_import_stubs
            .iter()
            .map(|stub| stub.as_str())
            .filter(|stub| {
                !is_module_augmentation_stub(stub) && self.global_augmentation(stub).is_none()
            })
    }

    /// The `const name: T;` body of each stub written as a global augmentation.
    fn global_augmentation_declarations(&self) -> impl Iterator<Item = &str> {
        self.virtual_ts_options
            .auto_import_stubs
            .iter()
            .filter_map(|stub| self.global_augmentation(stub))
    }

    /// `const name: T;` for a `declare const name: T;` stub whose framework
    /// declaration is a `declare global` augmentation. A script global merges
    /// ahead of every augmentation whatever the program order; written as an
    /// augmentation, the stub yields to one the program loads earlier, as the
    /// framework's own declaration does under tsc.
    fn global_augmentation<'stub>(&self, stub: &'stub str) -> Option<&'stub str> {
        if self.ambient_order.global_augmentation_names.is_empty() {
            return None;
        }
        let declaration = stub.strip_prefix("declare ")?;
        let (name, _) = declaration.strip_prefix("const ")?.split_once(':')?;
        self.ambient_order
            .global_augmentation_names
            .contains(name.trim())
            .then_some(declaration)
    }

    pub(super) fn push_stub_include_paths(&self, includes: &mut Vec<CompactString>) {
        if self.has_global_auto_import_stubs() {
            includes.push(AUTO_IMPORT_STUBS_FILE.into());
        }
        if self.has_module_augmentation_stubs() {
            includes.push(MODULE_AUGMENTATION_STUBS_FILE.into());
        }
        includes.push(VUE_MODULE_STUBS_FILE.into());
    }
}

impl VirtualProject {
    /// A stub that names an authored script module must load its mirror.
    ///
    /// A global component typed by a barrel (Nuxt's `components.d.ts` can name
    /// `form/index.ts`) would otherwise load the original, which keeps
    /// unrewritten `.vue` imports and reports TS2307 that vue-tsc never sees.
    /// An auto-imported type re-exported `from` its module would otherwise be a
    /// different module instance than the one a file imports directly.
    fn push_mirrored_stub(&self, content: &mut CompactString, stub: &str) {
        let mut copied = 0;
        let mut cursor = 0;
        while let Some((start, end)) = next_module_specifier(stub, cursor) {
            cursor = end;
            let Some(mirror) = stub
                .get(start..end)
                .and_then(|specifier| self.stub_mirror(specifier))
            else {
                continue;
            };
            content.push_str(stub.get(copied..start).unwrap_or_default());
            content.push_str(&mirror);
            copied = end;
        }
        content.push_str(stub.get(copied..).unwrap_or_default());
    }

    /// `./relative` for an absolute project specifier whose script module is
    /// mirrored at the same relative path, keeping the authored extension form.
    /// A lowered `.tsx`/`.jsx` module is named by its own mirror instead,
    /// the file a direct import of it is rewritten to.
    fn stub_mirror(&self, specifier: &str) -> Option<CompactString> {
        let path = std::path::Path::new(specifier);
        if !path.is_absolute() || specifier.contains("/node_modules/") {
            return None;
        }
        let relative = path.strip_prefix(&self.project_root).ok()?;
        let mirror = mirror_candidates(specifier)
            .into_iter()
            .find_map(|(stem, extension)| self.stub_mirror_target(stem, extension))?;
        let relative = match mirror {
            StubMirror::SamePath => relative,
            StubMirror::Lowered(virtual_path) => {
                virtual_path.strip_prefix(&self.virtual_root).ok()?
            }
        };
        let mut rendered = CompactString::from("./");
        rendered.push_str(&relative.to_string_lossy().replace('\\', "/"));
        Some(rendered)
    }

    /// Where the project file `{stem}{extension}` is mirrored, when it is
    /// mirrored under the virtual root at its own path or, lowered, at that
    /// path with `.ts` (`.js` for `.jsx`) appended. Paths compare by component: a Windows
    /// specifier reaches here with `/` separators, its mirror with `\`.
    fn stub_mirror_target(&self, stem: &str, extension: &str) -> Option<StubMirror<'_>> {
        let relative = std::path::Path::new(stem)
            .strip_prefix(&self.project_root)
            .ok()?;
        let mut candidate = std::ffi::OsString::from(stem);
        candidate.push(extension);
        let candidate = std::path::PathBuf::from(candidate);
        let virtual_path = self.original_index.get(&candidate)?;
        if !candidate.is_file() {
            return None;
        }
        let mut same_path = self.virtual_root.join(relative).into_os_string();
        same_path.push(extension);
        if virtual_path.as_path() == std::path::Path::new(&same_path) {
            return Some(StubMirror::SamePath);
        }
        let suffix = match candidate.extension()?.to_str()? {
            "tsx" => ".ts",
            "jsx" => ".js",
            _ => return None,
        };
        same_path.push(suffix);
        (virtual_path.as_path() == std::path::Path::new(&same_path))
            .then_some(StubMirror::Lowered(virtual_path))
    }
}

/// How a stub reaches the mirror of the project module it names.
enum StubMirror<'project> {
    /// The mirror sits at the module's own path, so the authored spelling
    /// resolves to it.
    SamePath,
    /// The module is lowered to this file, which no spelling of the
    /// original path resolves to.
    Lowered(&'project std::path::Path),
}

/// The files a specifier can name, as `(stem, extension)`: the path itself,
/// and the TypeScript files TypeScript resolves it to. A `.mjs` or `.cjs`
/// specifier is how a `.mts` or `.cts` module, or its declaration, is
/// imported; an extensionless one also names a `.d.ts`.
fn mirror_candidates(specifier: &str) -> Vec<(&str, &'static str)> {
    if let Some(stem) = specifier.strip_suffix(".mjs") {
        return vec![(specifier, ""), (stem, ".mts"), (stem, ".d.mts")];
    }
    if let Some(stem) = specifier.strip_suffix(".cjs") {
        return vec![(specifier, ""), (stem, ".cts"), (stem, ".d.cts")];
    }
    [
        "",
        ".ts",
        ".tsx",
        ".mts",
        ".d.ts",
        "/index.ts",
        "/index.tsx",
    ]
    .into_iter()
    .map(|extension| (specifier, extension))
    .collect()
}

/// The byte range of the next quoted module specifier at or after `from`:
/// the operand of `import(…)` or of a `from` clause.
fn next_module_specifier(stub: &str, from: usize) -> Option<(usize, usize)> {
    let mut cursor = from;
    loop {
        let rest = stub.get(cursor..)?;
        let open = ["import(", " from "]
            .into_iter()
            .filter_map(|lead| Some(rest.find(lead)? + lead.len()))
            .min()?
            + cursor;
        cursor = open;
        let Some(quote) = stub
            .get(open..open + 1)
            .filter(|quote| *quote == "'" || *quote == "\"")
        else {
            continue;
        };
        let start = open + 1;
        let length = stub.get(start..)?.find(quote)?;
        return Some((start, start + length));
    }
}

fn is_module_augmentation_stub(stub: &str) -> bool {
    stub.starts_with(MODULE_AUGMENTATION_STUB_PREFIX)
}
