//! Corsa 7.0.2 keeps unchanged files' recorded diagnostics when a file that
//! affects the global scope joins the program or changes; TypeScript 6.0.3
//! rechecks them. The build info records those files and their versions, so a
//! run can tell when the diagnostics it reused may be stale.

use serde::Deserialize;
use vize_carton::String;

/// One file of a recorded program, as its build info names it.
#[derive(Debug, PartialEq, Eq)]
pub(super) struct ProgramFile {
    /// Path relative to the build info's directory.
    pub(super) name: String,
    /// Corsa's content version.
    pub(super) version: String,
    /// Whether the file affects the global scope.
    pub(super) global: bool,
}

#[derive(Deserialize)]
struct BuildInfo {
    #[serde(rename = "fileNames", default)]
    file_names: Vec<String>,
    #[serde(rename = "fileInfos", default)]
    file_infos: Vec<FileInfo>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum FileInfo {
    Detailed {
        version: String,
        #[serde(rename = "affectsGlobalScope", default)]
        affects_global_scope: bool,
    },
    // A bare version string: the file does not affect the global scope.
    Version(String),
}

/// The files a build info records, or `None` when it cannot be read.
pub(super) fn program_files(bytes: &[u8]) -> Option<Vec<ProgramFile>> {
    let info: BuildInfo = serde_json::from_slice(bytes).ok()?;
    if info.file_names.len() != info.file_infos.len() {
        return None;
    }
    Some(
        info.file_names
            .into_iter()
            .zip(info.file_infos)
            .map(|(name, info)| match info {
                FileInfo::Detailed {
                    version,
                    affects_global_scope,
                } => ProgramFile {
                    name,
                    version,
                    global: affects_global_scope,
                },
                FileInfo::Version(version) => ProgramFile {
                    name,
                    version,
                    global: false,
                },
            })
            .collect(),
    )
}

/// Whether the run recorded a different set or version of global-scope files.
pub(super) fn global_scope_changed(recorded: &[ProgramFile], current: &[ProgramFile]) -> bool {
    global_scope_files(recorded) != global_scope_files(current)
}

/// Sorted `(file, version)` pairs of the files that affect the global scope.
fn global_scope_files(files: &[ProgramFile]) -> Vec<(&str, &str)> {
    let mut files = files
        .iter()
        .filter(|file| file.global)
        .map(|file| (file.name.as_str(), file.version.as_str()))
        .collect::<Vec<_>>();
    files.sort_unstable();
    files
}

#[cfg(test)]
mod tests {
    use super::{global_scope_changed, global_scope_files, program_files};
    use vize_carton::String;

    fn build_info(globals: &str, module_version: &str) -> String {
        let mut text = String::from(
            r#"{"version":"7.0.2","fileNames":["lib.es5.d.ts","./src/globals.ts","./src/a.ts"],"fileInfos":[{"version":"l1","affectsGlobalScope":true},"#,
        );
        text.push_str(globals);
        text.push(',');
        text.push_str(module_version);
        text.push_str(r#"],"semanticDiagnosticsPerFile":[3]}"#);
        text
    }

    fn files(text: &str) -> Vec<super::ProgramFile> {
        program_files(text.as_bytes()).unwrap()
    }

    #[test]
    fn global_scope_files_keep_only_flagged_entries() {
        let text = build_info(
            r#"{"version":"g1","signature":"s","affectsGlobalScope":true}"#,
            r#""a1""#,
        );
        assert_eq!(
            global_scope_files(&files(&text)),
            vec![("./src/globals.ts", "g1"), ("lib.es5.d.ts", "l1")]
        );
        let misaligned = r#"{"fileNames":["a.ts"],"fileInfos":[]}"#;
        assert_eq!(program_files(misaligned.as_bytes()), None);
    }

    #[test]
    fn only_global_scope_changes_invalidate_reused_diagnostics() {
        let initial = files(&build_info(r#""g0""#, r#""a1""#));
        // An ordinary module edit keeps Corsa's own invalidation.
        let edited = files(&build_info(r#""g0""#, r#""a2""#));
        assert!(!global_scope_changed(&initial, &edited));
        // A newly imported module that adds `declare global`.
        let joined = files(&build_info(
            r#"{"version":"g0","affectsGlobalScope":true}"#,
            r#""a2""#,
        ));
        assert!(global_scope_changed(&edited, &joined));
        // An edited global declaration.
        let changed = files(&build_info(
            r#"{"version":"g1","affectsGlobalScope":true}"#,
            r#""a2""#,
        ));
        assert!(global_scope_changed(&joined, &changed));
    }
}
