use std::path::{Path, PathBuf};

use super::{Augmentations, Sources, changed, cold};
use crate::batch::executor::cli::global_scope::{ProgramFile, program_files};
use vize_carton::String;

const AUGMENTATION: &[u8] =
    b"import 'dayjs'\ndeclare module 'dayjs' { interface Dayjs { fromNow(): string } }\n";
const PLAIN: &[u8] = b"export const ready = true\n";

const MAIN: &str = "../src/main.ts";
const PLUGIN: &str = "../../node_modules/dayjs/plugin/relativeTime.d.ts";
const DAYJS: &str = "../../node_modules/dayjs/index.d.ts";

/// A virtual root `project/` with its build info directory, next to an
/// installed `node_modules/` the run does not own.
struct Case {
    _directory: tempfile::TempDir,
    root: PathBuf,
}

impl Case {
    pub fn new() -> Self {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path().to_path_buf();
        std::fs::create_dir_all(root.join("project/.vize-buildinfo")).unwrap();
        std::fs::create_dir_all(root.join("node_modules/dayjs/plugin")).unwrap();
        Self {
            _directory: directory,
            root,
        }
    }

    fn directory(&self) -> PathBuf {
        self.root.join("project/.vize-buildinfo")
    }

    fn write(&self, relative: &str, content: &[u8]) {
        std::fs::write(self.root.join(relative), content).unwrap();
    }

    /// Classify with `main.ts` as Vize's generated source holding `main`.
    fn sources<'a>(&self, directory: &'a Path, main: &[u8]) -> Sources<'a> {
        let main_path = self.root.join("project/src/main.ts");
        Sources::from_generated(
            directory,
            &self.root.join("project"),
            [(main_path.as_path(), main)].into_iter(),
        )
    }
}

fn files(entries: &[(&str, &str)]) -> Vec<ProgramFile> {
    let names = entries.iter().map(|(name, _)| *name).collect::<Vec<_>>();
    let versions = entries
        .iter()
        .map(|(_, version)| *version)
        .collect::<Vec<_>>();
    let text = serde_json::json!({"fileNames": names, "fileInfos": versions}).to_string();
    program_files(text.as_bytes()).unwrap()
}

fn names(names: &[&str]) -> Vec<String> {
    names.iter().map(|name| String::from(*name)).collect()
}

#[test]
fn a_cold_run_classifies_vize_sources_without_reading_installed_files() {
    let case = Case::new();
    let directory = case.directory();
    // The installed file does not even exist: a cold run does not look.
    let state = cold(
        &files(&[(MAIN, "m1"), (DAYJS, "d1")]),
        &case.sources(&directory, AUGMENTATION),
    );
    assert_eq!(
        state,
        Augmentations {
            declaring: names(&[MAIN]),
            unread: names(&[DAYJS]),
        }
    );
}

#[test]
fn augmentations_joining_changing_or_leaving_the_program_are_stale() {
    let case = Case::new();
    let directory = case.directory();
    case.write("node_modules/dayjs/index.d.ts", PLAIN);
    case.write("node_modules/dayjs/plugin/relativeTime.d.ts", AUGMENTATION);
    let plain = case.sources(&directory, PLAIN);
    let first = files(&[(MAIN, "m1"), (DAYJS, "d1")]);
    let recorded = cold(&first, &plain);

    // An ordinary module edit keeps Corsa's own invalidation.
    let edited = files(&[(MAIN, "m2"), (DAYJS, "d1")]);
    assert_eq!(
        changed(&first, &edited, &recorded, &plain),
        (false, cold(&first, &plain))
    );

    // A plugin declaration joins the program through a new import.
    let joined = files(&[(MAIN, "m2"), (DAYJS, "d1"), (PLUGIN, "p1")]);
    let with_plugin = Augmentations {
        declaring: names(&[PLUGIN]),
        unread: names(&[DAYJS]),
    };
    assert_eq!(
        changed(&first, &joined, &recorded, &plain),
        (true, with_plugin)
    );

    // The import is dropped and the plugin leaves the program.
    let with_plugin = changed(&first, &joined, &recorded, &plain).1;
    assert_eq!(
        changed(&joined, &edited, &with_plugin, &plain),
        (true, cold(&first, &plain))
    );

    // A local augmentation joins, then an edit removes it again.
    let local = case.sources(&directory, AUGMENTATION);
    let declared = Augmentations {
        declaring: names(&[MAIN]),
        unread: names(&[DAYJS]),
    };
    assert_eq!(
        changed(&first, &edited, &recorded, &local),
        (true, declared)
    );
    let declared = changed(&first, &edited, &recorded, &local).1;
    let removed = files(&[(MAIN, "m3"), (DAYJS, "d1")]);
    assert_eq!(
        changed(&edited, &removed, &declared, &plain),
        (true, cold(&first, &plain))
    );
}

#[test]
fn unread_installed_files_vouch_only_while_their_version_holds() {
    let case = Case::new();
    let directory = case.directory();
    case.write("node_modules/dayjs/index.d.ts", PLAIN);
    let sources = case.sources(&directory, PLAIN);
    let first = files(&[(MAIN, "m1"), (DAYJS, "d1")]);
    let recorded = cold(&first, &sources);
    // A reinstalled package: its former content is unknown.
    let reinstalled = files(&[(MAIN, "m1"), (DAYJS, "d2")]);
    assert!(changed(&first, &reinstalled, &recorded, &sources).0);
    // Leaving the program, it is read: still plain.
    let left = files(&[(MAIN, "m2")]);
    assert!(!changed(&first, &left, &recorded, &sources).0);
    // A departed file that no longer exists cannot vouch for itself.
    std::fs::remove_file(case.root.join("node_modules/dayjs/index.d.ts")).unwrap();
    assert!(changed(&first, &left, &recorded, &sources).0);
}
