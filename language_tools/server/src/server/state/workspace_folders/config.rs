//! Reuse one host evaluation for editor flags and per-file linter plans.
use super::{
    ConfigDocument, LintPlanScope, LinterConfigPlanWithConfigRuleOptions, LinterFeatureFlags, Path,
    PathBuf, ProjectIgnoreSet, ServerState, WorkspaceFolderConfig,
};

impl WorkspaceFolderConfig {
    #[cfg(feature = "native")]
    pub(super) fn deferred(root: PathBuf) -> Self {
        Self::refused(root)
    }

    pub(super) fn refused(root: PathBuf) -> Self {
        Self {
            valid: false,
            root,
            plan: Default::default(),
            scopes: Vec::new(),
            global_ignores: Vec::new(),
            project_ignores: None,
            features: Default::default(),
            plugin_lint: None,
        }
    }

    pub(super) fn from_project(
        root: PathBuf,
        document: &ConfigDocument,
        source_path: Option<&Path>,
        project_root: Option<&Path>,
    ) -> Self {
        let compatibility = document
            .compiler_compatibility_vue_version()
            .or(document.legacy_compatibility_vue_version());
        let compiler_vapor = document.compiler_vapor();
        let (_, flags) = document.clone().into_config_and_features();
        let features =
            LinterFeatureFlags::from_config_features(flags, compatibility, compiler_vapor);
        let plan = if source_path.is_some() {
            document.linter_plan_with_config_rule_options()
        } else {
            LinterConfigPlanWithConfigRuleOptions::default()
        };
        let config_dir = source_path.and_then(Path::parent).unwrap_or(&root);
        let scopes = plan
            .plan
            .entries
            .iter()
            .map(|entry| {
                LintPlanScope::new(
                    entry.base_path.as_deref(),
                    entry.files.as_deref(),
                    &entry.ignores,
                    config_dir,
                    &root,
                )
            })
            .collect();
        let project_ignores =
            project_root.and_then(|_| ProjectIgnoreSet::new(&plan.plan.global_ignores, config_dir));
        let global_ignores = plan
            .plan
            .global_ignores
            .iter()
            .filter(|_| project_root.is_none())
            .map(|entry| {
                LintPlanScope::new(
                    entry.base_path.as_deref(),
                    None,
                    std::slice::from_ref(&entry.pattern),
                    config_dir,
                    &root,
                )
            })
            .collect();
        let plugin_lint = super::super::plugin_lint::PluginLintHost::plan(
            document,
            source_path,
            &plan.plan.base.rules,
            "lsp",
        )
        .map(std::sync::Arc::new);
        Self {
            valid: true,
            root,
            plan,
            scopes,
            global_ignores,
            project_ignores,
            features,
            plugin_lint,
        }
    }
}

impl ServerState {
    pub(in crate::server::state) fn refuse_unconfigured_linter_context(&self, root: &Path) {
        let mut contexts = self.workspace_folder_configs.write();
        if !contexts.iter().any(|context| context.root == root) {
            contexts.push(WorkspaceFolderConfig::refused(root.to_path_buf()));
        }
    }

    pub(in crate::server::state) fn install_project_linter_context(
        &self,
        root: &Path,
        document: &ConfigDocument,
        source_path: Option<&Path>,
        project_root: Option<&Path>,
        features: vize_shared_lib::config::ConfigFeatureFlags,
    ) {
        let mut context = WorkspaceFolderConfig::from_project(
            root.to_path_buf(),
            document,
            source_path,
            project_root,
        );
        context.features =
            LinterFeatureFlags::from_config_features(features, None, document.compiler_vapor());
        let mut contexts = self.workspace_folder_configs.write();
        contexts.retain(|context| context.root != root);
        contexts.push(context);
    }
}
