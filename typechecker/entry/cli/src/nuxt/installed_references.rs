//! Installed declarations Nuxt's generated manifests reference.
//!
//! `.nuxt/nuxt.d.ts` loads `@nuxt/nitro-server`'s augmentations (the type of
//! `useRequestEvent()` and `useRuntimeConfig().nitro`) through a triple-slash
//! reference. A program that starts from a solution holds the generated
//! declarations but not that manifest: loading it would also load the
//! auto-import manifests Nuxt detection already supplies. Only the installed
//! declarations it references are loaded, as tsc does, from the stub file.

use std::path::{Path, PathBuf};

use vize_shared_lib::{FxHashSet, String, cstr};

use vize_typechecker_input::tsconfig_inputs::installed_reference_declarations;

/// One `/// <reference path>` stub per installed declaration that a generated
/// manifest of the program references and no program file loads itself.
pub(super) fn installed_reference_stubs(
    generated_files: &[PathBuf],
    declaration_graph: &FxHashSet<PathBuf>,
    program_files: &[PathBuf],
) -> Vec<String> {
    let loaded = program_files.iter().collect::<FxHashSet<_>>();
    let mut references = generated_files
        .iter()
        // A manifest that is a program file loads its references natively.
        .filter(|path| declaration_graph.contains(*path) && !loaded.contains(path))
        .flat_map(|path| installed_reference_declarations(path))
        .filter(|path| !loaded.contains(path))
        .collect::<Vec<_>>();
    references.sort();
    references.dedup();
    references
        .iter()
        .filter_map(|path| reference_directive(path))
        .collect()
}

fn reference_directive(path: &Path) -> Option<String> {
    let path = path.to_str()?.replace('\\', "/");
    // A path holding a quote cannot be spelled in the directive.
    (!path.contains('"')).then(|| cstr!("/// <reference path=\"{path}\" />"))
}
