//! The package-resolution settings of one project.

use super::VirtualProject;
use vize_typechecker_resolver::package_resolution::PackageResolutionSettings;

impl VirtualProject {
    pub fn package_resolution_settings(&self) -> PackageResolutionSettings {
        PackageResolutionSettings::new(
            self.load_compiler_options(self.resolved_tsconfig_path().as_deref())
                .unwrap_or_default(),
            self.governing_config_paths(),
        )
    }
}
