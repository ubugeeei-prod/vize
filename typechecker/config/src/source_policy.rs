//! One extension and diagnostic policy for a TypeScript project snapshot.
//!
//! Source discovery, virtual-project materialization, and Corsa diagnostic
//! requests must agree on the same effective `allowJs` / `checkJs` values.
//! Keeping the classification here prevents each layer from growing a slightly
//! different extension whitelist.
#![expect(clippy::disallowed_types, reason = "serde_json keys are std String")] // serde_json::Map keys are std::string::String.

use std::path::Path;

use serde_json::{Map, Value};
use vize_corsa::error::CorsaResult;

use crate::{compiler_options::CompilerOptionsContext, paths::is_declaration_file};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct SourceFilePolicy {
    allow_javascript: bool,
    check_javascript: bool,
    javascript_explicitly_denied: bool,
    implicit_any_allowed: bool,
}

impl SourceFilePolicy {
    /// Read the policy one project file decides, `extends` included.
    pub fn for_config(project_root: &Path, config: &Path) -> CorsaResult<Self> {
        let options = CompilerOptionsContext::new(project_root).load_verbatim(config, None)?;
        Ok(Self::from_compiler_options(&options))
    }

    pub fn from_compiler_options(compiler_options: &Map<std::string::String, Value>) -> Self {
        Self {
            allow_javascript: compiler_options
                .get("allowJs")
                .and_then(Value::as_bool)
                .unwrap_or_else(|| option_enabled(compiler_options, "checkJs")),
            check_javascript: option_enabled(compiler_options, "checkJs"),
            javascript_explicitly_denied: compiler_options.get("allowJs")
                == Some(&Value::Bool(false)),
            // `strict` stands in for an undeclared `noImplicitAny`; both default on.
            implicit_any_allowed: ["noImplicitAny", "strict"]
                .iter()
                .find_map(|name| compiler_options.get(*name).and_then(Value::as_bool))
                == Some(false),
        }
    }

    pub fn allows_javascript(self) -> bool {
        self.allow_javascript
    }

    pub fn checks_javascript(self) -> bool {
        self.check_javascript
    }

    /// A per-file pragma may opt in only when the project did not deny JS.
    pub fn explicitly_denies_javascript(self) -> bool {
        self.javascript_explicitly_denied
    }

    /// Whether an import may load a JavaScript module the project did not list.
    /// Without `allowJs`, TypeScript still reads an imported JavaScript module
    /// for its types when `noImplicitAny` is off, and refuses it (TS7016) when
    /// it is on.
    pub fn resolves_javascript_imports(self) -> bool {
        self.allow_javascript || self.implicit_any_allowed
    }

    pub fn accepts_project_source(self, path: &Path) -> bool {
        is_typescript_family(path)
            || is_vue(path)
            || is_declaration_file(path)
            || self.allow_javascript && is_javascript_family(path)
    }

    pub fn accepts_diagnostic_input(self, path: &Path) -> bool {
        is_typescript_family(path) || self.allow_javascript && is_javascript_family(path)
    }
}

fn option_enabled(options: &Map<std::string::String, Value>, name: &str) -> bool {
    options.get(name).and_then(Value::as_bool).unwrap_or(false)
}

fn is_typescript_family(path: &Path) -> bool {
    matches!(extension(path), Some("ts" | "tsx" | "mts" | "cts"))
}

fn is_javascript_family(path: &Path) -> bool {
    matches!(extension(path), Some("js" | "jsx" | "mjs" | "cjs"))
}

fn is_vue(path: &Path) -> bool {
    extension(path) == Some("vue")
}

fn extension(path: &Path) -> Option<&str> {
    path.extension().and_then(|extension| extension.to_str())
}

#[cfg(test)]
mod tests {
    use super::SourceFilePolicy;
    use serde_json::json;
    use std::path::Path;

    fn policy(options: serde_json::Value) -> SourceFilePolicy {
        SourceFilePolicy::from_compiler_options(options.as_object().unwrap())
    }

    #[test]
    fn allowjs_controls_membership_while_checkjs_only_controls_diagnostics() {
        let typescript_only = policy(json!({ "allowJs": false, "checkJs": true }));
        let allow_js = policy(json!({ "allowJs": true, "checkJs": false }));

        for path in [
            "App.vue",
            "entry.ts",
            "view.tsx",
            "module.mts",
            "config.cts",
        ] {
            assert!(
                typescript_only.accepts_project_source(Path::new(path)),
                "{path}"
            );
            assert!(typescript_only.accepts_diagnostic_input(Path::new(path)) || path == "App.vue");
        }
        for path in ["entry.js", "view.jsx", "module.mjs", "config.cjs"] {
            assert!(
                !typescript_only.accepts_project_source(Path::new(path)),
                "{path}"
            );
            assert!(allow_js.accepts_project_source(Path::new(path)), "{path}");
            assert!(allow_js.accepts_diagnostic_input(Path::new(path)), "{path}");
        }
        assert!(!typescript_only.allows_javascript());
        assert!(typescript_only.checks_javascript());
        assert!(allow_js.allows_javascript());
        assert!(!allow_js.checks_javascript());
    }

    #[test]
    fn javascript_imports_load_unless_an_implicit_any_is_an_error() {
        for (options, resolves) in [
            (json!({}), false),
            (json!({ "strict": true }), false),
            (json!({ "strict": false }), true),
            (json!({ "noImplicitAny": false }), true),
            (json!({ "strict": true, "noImplicitAny": false }), true),
            (json!({ "strict": false, "noImplicitAny": true }), false),
            (json!({ "allowJs": false, "strict": false }), true),
            (json!({ "allowJs": true, "strict": true }), true),
        ] {
            assert_eq!(
                policy(options.clone()).resolves_javascript_imports(),
                resolves,
                "{options}"
            );
        }
    }

    #[test]
    fn checkjs_implies_allowjs_only_when_allowjs_is_absent() {
        let implicit = policy(json!({ "checkJs": true }));
        assert!(implicit.allows_javascript());
        assert!(implicit.checks_javascript());
        assert!(implicit.accepts_project_source(Path::new("entry.js")));
        let explicit = policy(json!({ "allowJs": false, "checkJs": true }));
        assert!(!explicit.allows_javascript());
        assert!(explicit.checks_javascript());
        assert!(!explicit.accepts_project_source(Path::new("entry.js")));
    }
}
