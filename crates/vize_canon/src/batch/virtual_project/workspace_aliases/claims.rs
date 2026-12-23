//! Paths that ordinary dependency links must leave to workspace aliases.

use std::path::PathBuf;

use vize_carton::{FxHashMap, FxHashSet};

use super::{VirtualProject, WorkspaceAliasPlan};

impl VirtualProject {
    pub(in super::super) fn workspace_alias_claims(
        &self,
        plan: &WorkspaceAliasPlan,
    ) -> FxHashSet<PathBuf> {
        if plan.linked_packages.is_empty() {
            return super::rebase::claims_with_source_coordinates(&plan.targets);
        }
        let (linked, private) = plan
            .targets
            .iter()
            .map(|(alias, target)| (alias.clone(), target.clone()))
            .partition::<FxHashMap<_, _>, _>(|(alias, _)| plan.linked_packages.contains(alias));
        let mut claims = super::rebase::claims_with_source_coordinates(&private);
        claims.extend(linked.into_keys().map(|alias| alias.join("package.json")));
        claims
    }
}
