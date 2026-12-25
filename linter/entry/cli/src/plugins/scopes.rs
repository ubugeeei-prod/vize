//! Share planned jobs among files with the same effective rule policy.
use std::path::{Path, PathBuf};
use vize_cli_shared::config::plugin_plan::VerifiedPluginPlan;
use vize_cli_shared::config::{LintRuleSeverity, LinterConfig, LinterConfigPlan};
use vize_linter::plugin_batch::lint::PluginLintJobs;
use vize_shared_lib::{FxHashMap, String};

pub(super) struct ScopedJobs {
    pub(super) jobs: Vec<Option<PluginLintJobs>>,
    pub(super) files: FxHashMap<PathBuf, usize>,
}

/// Start the one sidecar if any scope can enable a rule, including root-off rules.
pub(super) fn possible_severities(plan: &LinterConfigPlan) -> FxHashMap<String, LintRuleSeverity> {
    let mut possible = plan.base.rules.clone();
    for entry in &plan.entries {
        for (name, level) in &entry.rules {
            if !matches!(level, LintRuleSeverity::Off) {
                possible.insert(name.clone(), *level);
            }
        }
    }
    possible
}

impl ScopedJobs {
    pub(super) fn new(
        plan: &VerifiedPluginPlan,
        configs: &[LinterConfig],
        files: &[PathBuf],
        indices: &[usize],
    ) -> Result<Self, String> {
        if files.len() != indices.len() {
            return Err(
                "[plugin/plan-invalid] file scope count differs from the lint inputs".into(),
            );
        }
        let mut policies = Vec::new();
        let mut groups = Vec::with_capacity(configs.len());
        let mut jobs = Vec::new();
        for config in configs {
            let group = match policies.iter().position(|known| *known == &config.rules) {
                Some(group) => group,
                None => {
                    let group = jobs.len();
                    jobs.push(PluginLintJobs::plan(plan, &config.rules, "lint")?);
                    policies.push(&config.rules);
                    group
                }
            };
            groups.push(group);
        }
        let files = files
            .iter()
            .zip(indices)
            .map(|(file, index)| {
                groups
                    .get(*index)
                    .map(|group| (file.clone(), *group))
                    .ok_or_else(|| {
                        String::from("[plugin/plan-invalid] missing effective file scope")
                    })
            })
            .collect::<Result<FxHashMap<_, _>, _>>()?;
        Ok(Self { jobs, files })
    }

    pub(super) fn owns(&self, group: usize, file: &Path) -> bool {
        self.files.get(file).copied() == Some(group)
    }
}
