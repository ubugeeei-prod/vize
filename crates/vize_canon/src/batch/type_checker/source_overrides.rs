use std::path::{Path, PathBuf};

use vize_carton::{FxHashMap, String as CompactString};

use super::{BatchTypeChecker, collect_explicit_path_snapshot};
use crate::batch::error::CorsaResult;

impl BatchTypeChecker {
    /// Replace the contents of declarations for one scan and its dependency walk.
    pub fn scan_paths_with_overrides(
        &mut self,
        paths: &[PathBuf],
        overrides: &FxHashMap<PathBuf, CompactString>,
    ) -> CorsaResult<()> {
        let (valid, canonical) =
            collect_explicit_path_snapshot(paths, self.project.linked_sources()).into_parts();
        self.scan_explicit_snapshot(valid, canonical, false, overrides)
    }

    pub(super) fn register_explicit_paths<'a>(
        &mut self,
        valid: Vec<&Path>,
        canonical: &[PathBuf],
        overrides: &'a FxHashMap<PathBuf, CompactString>,
    ) -> CorsaResult<FxHashMap<PathBuf, &'a str>> {
        if overrides.is_empty() {
            self.project.register_prevalidated_paths(valid, canonical)?;
            return Ok(FxHashMap::default());
        }

        let mut ordinary_paths = Vec::new();
        let mut ordinary_canonical = Vec::new();
        let mut overridden = Vec::new();
        for (path, canonical) in valid.into_iter().zip(canonical) {
            if let Some(content) = overrides.get(canonical) {
                overridden.push((path, content.as_str()));
            } else {
                ordinary_paths.push(path);
                ordinary_canonical.push(canonical.clone());
            }
        }
        self.project
            .register_prevalidated_paths(ordinary_paths, &ordinary_canonical)?;
        self.project.register_paths_with_content(overridden)?;
        Ok(overrides
            .iter()
            .map(|(path, content)| (path.clone(), content.as_str()))
            .collect())
    }
}
