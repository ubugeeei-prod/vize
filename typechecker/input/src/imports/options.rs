use std::path::{Path, PathBuf};

const RESOLVE_EXTENSIONS: &[&str] = &[
    ".ts", ".tsx", ".d.ts", ".mts", ".d.mts", ".cts", ".d.cts", ".vue",
];
const JS_RESOLVE_EXTENSIONS: &[&str] = &[
    ".ts", ".tsx", ".d.ts", ".mts", ".d.mts", ".cts", ".d.cts", ".vue", ".js", ".jsx", ".mjs",
    ".cjs",
];

#[derive(Clone, Copy, Debug, Default, Eq, Hash, PartialEq)]
pub struct ImportFileOptions {
    pub include_js: bool,
    /// A `./Panel.js` import may name the lowered `Panel.tsx`.
    pub include_jsx: bool,
}

impl ImportFileOptions {
    pub fn path_has_typescript_source_extension(path: &Path) -> bool {
        let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
            return false;
        };
        RESOLVE_EXTENSIONS
            .iter()
            .any(|ext| name.ends_with(ext) && name.len() > ext.len())
    }

    pub fn javascript_extension_is_enabled(self, path: &Path) -> bool {
        let extension = path.extension().and_then(|extension| extension.to_str());
        self.include_js && matches!(extension, Some("js" | "jsx" | "mjs" | "cjs"))
    }

    pub fn resolve_extensions(self) -> &'static [&'static str] {
        if self.include_js {
            JS_RESOLVE_EXTENSIONS
        } else {
            RESOLVE_EXTENSIONS
        }
    }
}

#[derive(Debug)]
pub struct TransitiveLocalImports {
    pub registrations: Vec<PathBuf>,
    pub authored: Vec<PathBuf>,
    /// Importer-scoped package routes that Canon materializes as native package
    /// topology. They must never collapse into an exact-specifier map.
    pub package_routes: Vec<vize_typechecker_config::PackageRouteBinding>,
}

impl From<bool> for ImportFileOptions {
    fn from(include_jsx: bool) -> Self {
        Self {
            include_js: false,
            include_jsx,
        }
    }
}
