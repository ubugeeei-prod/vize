//! The project-wide virtual TypeScript options and what each SFC reads of them.

use crate::virtual_ts::VirtualTsOptions;

/// Project options beside the form every SFC of the project is generated with.
#[derive(Debug, Default)]
pub(super) struct ProjectVirtualTsOptions {
    project: VirtualTsOptions,
    sfc: VirtualTsOptions,
}

impl ProjectVirtualTsOptions {
    pub(super) fn new(project: VirtualTsOptions) -> Self {
        let sfc = VirtualTsOptions {
            // The stubs move to the shared ambient `.d.ts`. Their names are
            // read out of them once here, not once per SFC.
            auto_import_stubs: Vec::new(),
            auto_import_bindings: project.auto_import_binding_names(),
            template_globals: project.template_globals.clone(),
            css_modules: project.css_modules.clone(),
            external_template_bindings: project.external_template_bindings.clone(),
            reference_paths: project.reference_paths.clone(),
            strict_instance_globals: project.strict_instance_globals,
            component_declaration_names: project.component_declaration_names,
        };
        Self { project, sfc }
    }

    /// The options of one SFC before its own style modules apply.
    pub(super) fn sfc(&self) -> &VirtualTsOptions {
        &self.sfc
    }

    /// Change the project options; `update` may only add auto-import stubs.
    pub(super) fn add_stubs(&mut self, update: impl FnOnce(&mut VirtualTsOptions)) {
        let stubs = self.project.auto_import_stubs.len();
        update(&mut self.project);
        if self.project.auto_import_stubs.len() != stubs {
            self.sfc.auto_import_bindings = self.project.auto_import_binding_names();
        }
    }
}

impl std::ops::Deref for ProjectVirtualTsOptions {
    type Target = VirtualTsOptions;

    fn deref(&self) -> &VirtualTsOptions {
        &self.project
    }
}
