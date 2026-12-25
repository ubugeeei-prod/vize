//! The `vueCompilerOptions` of the project being checked.

use std::path::{Path, PathBuf};

use serde_json::{Map, Value};
use vize_typechecker_config::compiler_inputs::CompilerInputs;

use super::super::VirtualProject;

pub(in crate::batch::virtual_project) use vize_typechecker_config::vue_compiler_options::vue_target_from_options;
pub(super) use vize_typechecker_config::vue_compiler_options::{
    load_vue_compiler_options, load_vue_compiler_options_with_inputs,
};
pub use vize_typechecker_config::vue_compiler_options::{
    snapshot_tsconfig_vue_compiler_options, snapshot_tsconfig_vue_target,
};

/// Whether an unimported `useTemplateRef(...)` call is Vue's composable.
#[derive(Clone, Copy, Debug, Default)]
pub(in crate::batch::virtual_project) struct GlobalTemplateRef {
    /// `vueCompilerOptions.composables.useTemplateRef`, when the project sets it.
    pub(in crate::batch::virtual_project) explicit: Option<bool>,
    /// The program declares the global as Vue's own export (Nuxt's auto-imports).
    pub(in crate::batch::virtual_project) ambient: bool,
    /// `#imports` resolves to a module that re-exports Vue's `useTemplateRef`.
    pub(in crate::batch::virtual_project) imports_alias: bool,
}

impl GlobalTemplateRef {
    /// An explicit option decides; otherwise only Vue's own export counts.
    pub(in crate::batch::virtual_project) fn enabled(self) -> bool {
        self.explicit.unwrap_or(self.ambient)
    }
}

impl super::super::VirtualProject {
    /// The program declares the global `useTemplateRef` as Vue's own export
    /// (Nuxt's auto-import declarations do). Absent an explicit
    /// `composables.useTemplateRef`, the call then reads the template's refs.
    pub fn set_ambient_vue_template_ref(&mut self, declared: bool) {
        self.global_template_ref.ambient = declared;
    }

    /// The program's `#imports` module re-exports Vue's `useTemplateRef`
    /// (Nuxt's generated alias does), so a named import from it is Vue's.
    pub fn set_imports_alias_vue_template_ref(&mut self, reexported: bool) {
        self.global_template_ref.imports_alias = reexported;
    }

    /// Whether the effective tsconfig maps `#imports` to a module that
    /// re-exports Vue's own `useTemplateRef` (Nuxt's generated manifest). The
    /// first `paths` target that names a file decides, as in TypeScript.
    pub fn imports_alias_reexports_vue_template_ref(&self) -> bool {
        let alias = crate::virtual_ts::TemplateRefOwnership::IMPORTS_ALIAS;
        let Ok(flattened) =
            self.load_compiler_options_flattened(self.effective_tsconfig_path().as_deref())
        else {
            return false;
        };
        let Some(paths) = flattened.options.get("paths").and_then(Value::as_object) else {
            return false;
        };
        // TypeScript prefers the exact key, then the wildcard pattern with
        // the longest prefix (`"#*": ["./.nuxt/*"]`).
        let selected = paths.get(alias).map(|targets| (targets, "")).or_else(|| {
            paths
                .iter()
                .filter_map(|(pattern, targets)| {
                    let (prefix, suffix) = pattern.split_once('*')?;
                    let captured = alias.strip_prefix(prefix)?.strip_suffix(suffix)?;
                    Some((prefix.len(), targets, captured))
                })
                .max_by_key(|(prefix, _, _)| *prefix)
                .map(|(_, targets, captured)| (targets, captured))
        });
        let Some((targets, captured)) = selected else {
            return false;
        };
        let Some(targets) = targets.as_array() else {
            return false;
        };
        targets
            .iter()
            .filter_map(Value::as_str)
            .find_map(|target| {
                let target = target.replacen('*', captured, 1);
                let target = std::path::Path::new(&target);
                let target = if target.is_absolute() {
                    target.to_path_buf()
                } else {
                    self.project_root.join(target)
                };
                let with_suffix = |suffix: &str| {
                    let mut path = target.as_os_str().to_owned();
                    path.push(suffix);
                    std::path::PathBuf::from(path)
                };
                [
                    target.clone(),
                    with_suffix(".ts"),
                    with_suffix(".d.ts"),
                    target.join("index.ts"),
                    target.join("index.d.ts"),
                ]
                .into_iter()
                .find(|candidate| candidate.is_file())
            })
            .and_then(|path| std::fs::read_to_string(path).ok())
            .is_some_and(|source| crate::batch::reexports_vue_template_ref(&source))
    }

    /// Which `useTemplateRef` callees besides a `vue` import are Vue's own.
    pub fn template_ref_ownership(&self) -> crate::virtual_ts::TemplateRefOwnership {
        crate::virtual_ts::TemplateRefOwnership {
            global: self.global_template_ref.enabled(),
            imports_alias: self.global_template_ref.imports_alias,
        }
    }
}

impl VirtualProject {
    pub(in super::super) fn vue_target_manifest_path_with_inputs(
        &self,
        config: &Path,
        inputs: Option<&CompilerInputs>,
    ) -> Option<PathBuf> {
        let options = load_vue_compiler_options_with_inputs(Some(config), inputs).ok()?;
        if options.get("target").and_then(Value::as_str) != Some("auto") {
            return None;
        }
        let directory = config.parent().unwrap_or(&self.project_root);
        inputs
            .map_or_else(
                || crate::package_route::installed_package_manifest(directory, "vue"),
                |inputs| inputs.installed_vue_manifest(directory),
            )
            .map(|(path, _)| path)
    }

    pub(in super::super) fn refresh_vue_compiler_options(&mut self) {
        let path = self.resolved_tsconfig_path();
        let options = self.compiler_configuration.as_ref().map_or_else(
            || load_vue_compiler_options(path.as_deref()).ok(),
            |snapshot| Some(snapshot.vue_options.clone()),
        );
        self.global_template_ref.explicit = options
            .as_ref()
            .and_then(super::super::vue_check_options::configured_global_template_ref);
        super::super::typed_router_opt_in::refresh(self, options.as_ref(), path.as_deref());
        super::super::vue_check_options::resolve(
            &mut self.virtual_ts_check_options,
            options.as_ref(),
        );
        if path.is_none() {
            self.virtual_ts_check_options.check_unknown_props = true;
        }
        self.virtual_ts_check_options.vue_compiler_target =
            self.resolved_vue_compiler_target(path.as_deref(), options.as_ref());
    }

    #[expect(clippy::disallowed_types, reason = "serde_json keys are std String")]
    fn resolved_vue_compiler_target(
        &self,
        path: Option<&Path>,
        options: Option<&Map<std::string::String, Value>>,
    ) -> Option<vize_carton::config::VueVersion> {
        if let Some(snapshot) = self.compiler_configuration.as_ref() {
            return snapshot.vue_target().ok().flatten();
        }
        let (Some(path), Some(options)) = (path, options) else {
            return None;
        };
        vue_target_from_options(&self.project_root, path, options, None)
            .ok()
            .and_then(|(version, _manifest)| version)
    }

    #[cfg(test)]
    pub(crate) fn checks_unknown_props(&self) -> bool {
        self.virtual_ts_check_options.check_unknown_props
    }
}

#[cfg(test)]
mod tests;
