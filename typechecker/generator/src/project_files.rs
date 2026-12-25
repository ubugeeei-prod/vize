//! Names of the declaration files a generated project keeps at its root.

pub const AUTO_IMPORT_STUBS_FILE: &str = "__vize_auto_imports.d.ts";
pub const MODULE_AUGMENTATION_STUBS_FILE: &str = "__vize_module_augmentations.d.ts";
pub const VUE_MODULE_STUBS_FILE: &str = "__vize_vue_modules.d.ts";
/// Shared ambient helpers materialized once per program; generated `.vue.ts`
/// modules are emitted with their preamble hoisted into this file.
pub const SHARED_HELPERS_FILE: &str = crate::virtual_ts::SHARED_PREAMBLE_FILE_NAME;
/// Ambient declarations a generated root may own beside its documents.
pub const ROOT_DECLARATION_FILES: [&str; 4] = [
    AUTO_IMPORT_STUBS_FILE,
    MODULE_AUGMENTATION_STUBS_FILE,
    VUE_MODULE_STUBS_FILE,
    SHARED_HELPERS_FILE,
];
