//! Installed declarations a generated manifest references by path.

use std::{
    fs,
    path::{Path, PathBuf},
};

use super::super::NODE_MODULES_DIR;
use super::super::glob::normalize_input_path;
use super::super::matching::path_has_component;
use super::super::type_references::reference_directive_lines;
use super::{is_declaration_file, reference_path_attribute};

/// The installed declarations the `/// <reference path>` lines of `path` name.
/// [`super::reference_path_declaration_files`] leaves these out of mirrored inputs.
pub(crate) fn installed_reference_declarations(path: &Path) -> Vec<PathBuf> {
    let (Some(base_dir), Ok(content)) = (path.parent(), fs::read_to_string(path)) else {
        return Vec::new();
    };
    reference_directive_lines(&content)
        .filter_map(reference_path_attribute)
        .map(|reference| normalize_input_path(&base_dir.join(reference)))
        .filter(|path| {
            path_has_component(path, NODE_MODULES_DIR)
                && is_declaration_file(path)
                && path.is_file()
        })
        .collect()
}
