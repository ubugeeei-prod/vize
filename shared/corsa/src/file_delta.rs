//! The files that changed between two revisions of one generated project.

use std::path::PathBuf;

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct MaterializedFileDelta {
    pub changed: Vec<PathBuf>,
    pub created: Vec<PathBuf>,
    pub deleted: Vec<PathBuf>,
    pub topology_changed: bool,
}

impl MaterializedFileDelta {
    pub fn is_empty(&self) -> bool {
        self.changed.is_empty() && self.created.is_empty() && self.deleted.is_empty()
    }

    pub fn has_topology_changes(&self) -> bool {
        self.topology_changed
            || !self.created.is_empty()
            || !self.deleted.is_empty()
            || self.changed.iter().any(|path| {
                path.file_name().is_some_and(|name| {
                    name == "tsconfig.json" || name == "jsconfig.json" || name == "package.json"
                })
            })
    }
}
