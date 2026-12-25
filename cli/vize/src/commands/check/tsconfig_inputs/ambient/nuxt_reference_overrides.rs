//! Preserve the reference order without reintroducing Vue package shims.

use std::{fs, path::PathBuf};

use vize_shared_lib::{FxHashMap, FxHashSet, String};

use super::{
    declares_shadowing_ambient_module, is_declaration_file, normalize_input_path,
    reference_path_attribute,
};

pub(crate) fn nuxt_reference_overrides(program_files: &[PathBuf]) -> FxHashMap<PathBuf, String> {
    let mut visited = FxHashSet::default();
    let mut pending = program_files
        .iter()
        .filter(|path| path.ends_with(".nuxt/nuxt.d.ts") && visited.insert((*path).clone()))
        .filter_map(|path| {
            fs::read_to_string(path)
                .ok()
                .map(|source| (path.clone(), source))
        })
        .collect::<Vec<_>>();
    let mut shadowing_shims = FxHashSet::default();
    let mut overrides = FxHashMap::default();
    while let Some((path, source)) = pending.pop() {
        let Some(parent) = path.parent() else {
            continue;
        };
        let mut removed = Vec::new();
        let mut offset = 0;
        for line in source.split_inclusive('\n') {
            if let Some(reference) = reference_path_attribute(line) {
                let target = normalize_input_path(&parent.join(reference));
                if is_declaration_file(&target)
                    && visited.insert(target.clone())
                    && let Ok(declaration) = fs::read_to_string(&target)
                {
                    if declares_shadowing_ambient_module(&declaration) {
                        shadowing_shims.insert(target.clone());
                    } else {
                        pending.push((target.clone(), declaration));
                    }
                }
                if shadowing_shims.contains(&target) {
                    removed.push(offset..offset + line.trim_end_matches(['\r', '\n']).len());
                }
            }
            offset += line.len();
        }
        if !removed.is_empty() {
            let mut sanitized = source;
            for range in removed {
                sanitized.replace_range(range.clone(), &" ".repeat(range.len()));
            }
            overrides.insert(path, sanitized.into());
        }
    }
    overrides
}
