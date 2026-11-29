//! Selected-project conditions, loaded only for an explicit reference mode.

use std::{
    cell::OnceCell,
    path::{Path, PathBuf},
};

#[derive(Default)]
pub(crate) struct TypeReferenceContext {
    root: PathBuf,
    config: Option<PathBuf>,
    conditions: OnceCell<Option<ReferenceConditions>>,
}

#[derive(Default)]
pub(crate) struct ReferenceConditions {
    node: bool,
    custom: Vec<vize_l0::String>,
}

impl TypeReferenceContext {
    pub(crate) fn new(root: &Path, config: Option<&Path>) -> Self {
        Self {
            root: root.to_path_buf(),
            config: config.map(Path::to_path_buf),
            conditions: OnceCell::new(),
        }
    }

    pub(crate) fn conditions(&self) -> Option<&ReferenceConditions> {
        self.conditions
            .get_or_init(|| {
                let Some(config) = self.config.as_deref() else {
                    // TypeScript 6 defaults to the Bundler condition set.
                    return Some(ReferenceConditions::default());
                };
                // Reuse the checker's effective-config authority: package and
                // array extends, cycles and diamonds have the same semantics.
                let options =
                    vize_canon::snapshot_tsconfig_compiler_options(&self.root, config).ok()?;
                let node = match options.get("moduleResolution") {
                    Some(serde_json::Value::String(resolution)) => {
                        match resolution.to_ascii_lowercase().as_str() {
                            "bundler" => false,
                            "classic" | "node" | "node10" | "node16" | "nodenext" => true,
                            _ => return None,
                        }
                    }
                    Some(serde_json::Value::Null) | None => options
                        .get("module")
                        .and_then(serde_json::Value::as_str)
                        .is_some_and(|module| module.to_ascii_lowercase().starts_with("node")),
                    _ => return None,
                };
                let custom = match options.get("customConditions") {
                    Some(serde_json::Value::Array(values)) => values
                        .iter()
                        .map(|value| value.as_str().map(vize_l0::String::from))
                        .collect::<Option<Vec<_>>>()?,
                    Some(serde_json::Value::Null) | None => Vec::new(),
                    _ => return None,
                };
                Some(ReferenceConditions { node, custom })
            })
            .as_ref()
    }
}

impl ReferenceConditions {
    pub(super) fn contains(&self, name: &str, mode: &str) -> bool {
        matches!(name, "types" | "default")
            || name == mode
            || (self.node && name == "node")
            || self
                .custom
                .iter()
                .any(|condition| condition.as_str() == name)
    }
}
