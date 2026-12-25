//! Corsa follows a change to other files only through declarations that
//! changed. A deleted module leaves the text of its importers as it was, and
//! the declarations of `export * from './deleted';` read the same without the
//! module. Files behind it keep the diagnostics recorded while it existed.

use serde::Deserialize;
use vize_carton::{FxHashMap, FxHashSet};

use super::global_scope::ProgramFile;

/// File ids in a build info count from one.
#[derive(Deserialize)]
struct References {
    #[serde(rename = "referencedMap", default)]
    referenced_map: Vec<(usize, usize)>,
    #[serde(rename = "fileIdsList", default)]
    file_ids_list: Vec<Vec<usize>>,
}

/// Whether a file that is still in the program, with the same content, had
/// imported a module that is no longer in it. An importer that was edited
/// needs nothing: Corsa rechecks what depends on it.
pub(super) fn unchanged_importer_lost_a_module(
    recorded_bytes: &[u8],
    recorded: &[ProgramFile],
    current: &[ProgramFile],
) -> bool {
    let versions = current
        .iter()
        .map(|file| (file.name.as_str(), file.version.as_str()))
        .collect::<FxHashMap<_, _>>();
    let left = (1..)
        .zip(recorded)
        .filter(|(_, file)| !versions.contains_key(file.name.as_str()))
        .map(|(id, _)| id)
        .collect::<FxHashSet<usize>>();
    if left.is_empty() {
        return false;
    }
    let Ok(references) = serde_json::from_slice::<References>(recorded_bytes) else {
        // Unreadable imports cannot vouch for the reused diagnostics.
        return true;
    };
    let entry = |id: usize| id.checked_sub(1);
    references.referenced_map.iter().any(|(importer, list)| {
        let unchanged = entry(*importer)
            .and_then(|index| recorded.get(index))
            .is_some_and(|file| {
                versions.get(file.name.as_str()).copied() == Some(file.version.as_str())
            });
        unchanged
            && entry(*list)
                .and_then(|index| references.file_ids_list.get(index))
                .is_some_and(|ids| ids.iter().any(|id| left.contains(id)))
    })
}

#[cfg(test)]
mod tests {
    use super::super::global_scope::program_files;
    use super::unchanged_importer_lost_a_module;

    /// `use.ts` imports `index.ts`, which imports `names.ts`.
    const RECORDED: &str = r#"{"fileNames":["./names.ts","./index.ts","./use.ts"],"fileInfos":["n1","i1","u1"],"fileIdsList":[[1],[2]],"referencedMap":[[2,1],[3,2]]}"#;

    fn lost(current: &str) -> bool {
        unchanged_importer_lost_a_module(
            RECORDED.as_bytes(),
            &program_files(RECORDED.as_bytes()).unwrap(),
            &program_files(current.as_bytes()).unwrap(),
        )
    }

    #[test]
    fn only_an_unchanged_importer_of_a_module_that_left_calls_for_a_new_run() {
        // The module is gone and `index.ts` still names it.
        assert!(lost(
            r#"{"fileNames":["./index.ts","./use.ts"],"fileInfos":["i1","u1"]}"#
        ));
        // Renamed, with the import updated.
        assert!(!lost(
            r#"{"fileNames":["./other.ts","./index.ts","./use.ts"],"fileInfos":["n1","i2","u1"]}"#
        ));
        // A file that nothing imported.
        assert!(!lost(
            r#"{"fileNames":["./names.ts","./index.ts"],"fileInfos":["n1","i1"]}"#
        ));
        // An edit without a deletion.
        assert!(!lost(
            r#"{"fileNames":["./names.ts","./index.ts","./use.ts"],"fileInfos":["n2","i1","u1"]}"#
        ));
    }
}
