use std::path::{Path, PathBuf};

use super::{Augmentations, BuildInfoReceipt, Receipt, build_key, run_key};
use crate::batch::VirtualProject;
use vize_carton::String;

const CONFIG: &str = r#"{"compilerOptions":{"strict":true,"noEmit":true},"files":["__vize_helpers.d.ts","src/App.vue.ts","src/main.ts"]}"#;
const AUGMENTATION: &str = "declare module 'dayjs' { interface Dayjs { fromNow(): string } }\n";

struct Case {
    _directory: tempfile::TempDir,
    root: PathBuf,
}

impl Case {
    pub fn new() -> Self {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path().to_path_buf();
        std::fs::create_dir_all(root.join(".vize-buildinfo")).unwrap();
        std::fs::create_dir_all(root.join("src")).unwrap();
        std::fs::write(root.join("tsconfig.json"), CONFIG).unwrap();
        std::fs::write(root.join("corsa"), "corsa build one").unwrap();
        Self {
            _directory: directory,
            root,
        }
    }

    fn config(&self) -> PathBuf {
        self.root.join("tsconfig.json")
    }

    fn corsa(&self) -> PathBuf {
        self.root.join("corsa")
    }

    fn build_info(&self) -> PathBuf {
        self.root.join(".vize-buildinfo/tsconfig.tsbuildinfo")
    }

    fn receipt(&self) -> PathBuf {
        self.root
            .join(".vize-buildinfo/tsconfig.receipt.tsbuildinfo")
    }

    fn key(&self) -> String {
        run_key(&self.config(), &self.corsa(), 4).unwrap()
    }

    fn write(&self, relative: &str, content: &str) {
        std::fs::write(self.root.join(relative), content).unwrap();
    }

    fn prepare(&self) -> BuildInfoReceipt {
        BuildInfoReceipt::prepare(&self.build_info(), &self.config(), &self.corsa(), 4).unwrap()
    }

    /// One recorded run: the receipt for `key` over `files` and its build info.
    fn record(&self, key: String, files: &[(&str, &str)], augmentations: &[&str]) {
        std::fs::write(self.build_info(), build_info(files)).unwrap();
        let receipt = Receipt {
            key,
            augmentations: Augmentations {
                declaring: augmentations
                    .iter()
                    .map(|name| String::from(*name))
                    .collect(),
                unread: Vec::new(),
            },
        };
        std::fs::write(self.receipt(), serde_json::to_vec(&receipt).unwrap()).unwrap();
    }

    fn recorded_augmentations(&self) -> Augmentations {
        let receipt: Receipt =
            serde_json::from_slice(&std::fs::read(self.receipt()).unwrap()).unwrap();
        receipt.augmentations
    }

    /// A project whose virtual root is this case: its files are Vize's own.
    fn project(&self) -> VirtualProject {
        VirtualProject::new(&self.root).unwrap()
    }
}

fn build_info(files: &[(&str, &str)]) -> String {
    let names = files.iter().map(|(name, _)| *name).collect::<Vec<_>>();
    let versions = files
        .iter()
        .map(|(_, version)| *version)
        .collect::<Vec<_>>();
    serde_json::to_string(&serde_json::json!({
        "version": "7.0.2",
        "fileNames": names,
        "fileInfos": versions,
    }))
    .unwrap()
    .into()
}

fn key_of(config: &str, case: &Case) -> String {
    case.write("tsconfig.json", config);
    case.key()
}

#[test]
fn an_unchanged_run_reuses_the_build_info_without_rewriting_the_receipt() {
    let case = Case::new();
    let files = [("../src/main.ts", "m1"), ("../src/App.vue.ts", "a1")];
    case.record(case.key(), &files, &[]);
    let receipt = std::fs::read(case.receipt()).unwrap();
    let state = case.prepare();
    assert_eq!(
        std::fs::read_to_string(case.build_info()).unwrap(),
        build_info(&files)
    );
    assert!(
        !state
            .reused_stale_diagnostics(&case.build_info(), &case.project())
            .unwrap()
    );
    assert_eq!(std::fs::read(case.receipt()).unwrap(), receipt);
}

#[test]
fn another_vize_build_or_corsa_runtime_drops_the_build_info() {
    let case = Case::new();
    let files = [("../src/main.ts", "m1")];
    let other_build = build_key("another vize build", &case.config(), &case.corsa(), 4).unwrap();
    assert_ne!(other_build, case.key());
    case.record(other_build, &files, &[]);
    case.prepare();
    assert!(!case.build_info().exists());

    case.record(case.key(), &files, &[]);
    case.write("corsa", "corsa build two, reinstalled");
    case.prepare();
    assert!(!case.build_info().exists());

    // The checker count decides the diagnostic set.
    assert_ne!(
        run_key(&case.config(), &case.corsa(), 2).unwrap(),
        case.key()
    );
}

#[test]
fn compiler_options_and_declaration_roots_decide_the_key_but_module_roots_do_not() {
    let case = Case::new();
    let base = case.key();
    let options = CONFIG.replace(r#""strict":true"#, r#""strict":false"#);
    assert_ne!(key_of(&options, &case), base);
    let declaration_root = CONFIG.replace(r#""src/main.ts""#, r#""src/main.ts","src/shims.d.ts""#);
    assert_ne!(key_of(&declaration_root, &case), base);
    let module_root = CONFIG.replace(r#""src/main.ts""#, r#""src/main.ts","src/New.vue.ts""#);
    assert_eq!(key_of(&module_root, &case), base);

    // A receipt recorded before a declaration root joined drops the build info.
    case.write("tsconfig.json", CONFIG);
    case.record(case.key(), &[("../src/main.ts", "m1")], &[]);
    case.write("tsconfig.json", &declaration_root);
    case.prepare();
    assert!(!case.build_info().exists());
}

#[test]
fn a_missing_receipt_starts_without_the_build_info_and_reads_no_installed_file() {
    let case = Case::new();
    case.write("src/main.ts", AUGMENTATION);
    case.write("src/App.vue.ts", "export const label = 1\n");
    std::fs::write(case.build_info(), "{}").unwrap();
    let state = case.prepare();
    assert!(!case.build_info().exists());
    let files = [("../src/main.ts", "m1"), ("../src/App.vue.ts", "a1")];
    std::fs::write(case.build_info(), build_info(&files)).unwrap();
    assert!(
        !state
            .reused_stale_diagnostics(&case.build_info(), &case.project())
            .unwrap()
    );
    // Outside the project's virtual root, both files count as installed.
    assert_eq!(
        case.recorded_augmentations(),
        Augmentations {
            declaring: Vec::new(),
            unread: vec![
                String::from("../src/App.vue.ts"),
                String::from("../src/main.ts")
            ],
        }
    );
}

#[test]
fn a_joined_augmentation_reruns_and_the_next_unchanged_run_reuses() {
    let case = Case::new();
    case.write("src/App.vue.ts", "export const label = 1\n");
    case.write("src/main.ts", "import 'dayjs/plugin/relativeTime'\n");
    case.write("plugin.d.ts", AUGMENTATION);
    let before = [("../src/App.vue.ts", "a1"), ("../src/main.ts", "m1")];
    let after = [
        ("../src/App.vue.ts", "a1"),
        ("../src/main.ts", "m2"),
        ("../plugin.d.ts", "p1"),
    ];
    case.record(case.key(), &before, &[]);
    let state = case.prepare();
    std::fs::write(case.build_info(), build_info(&after)).unwrap();
    assert!(
        state
            .reused_stale_diagnostics(&case.build_info(), &case.project())
            .unwrap()
    );
    assert_eq!(
        case.recorded_augmentations(),
        Augmentations {
            declaring: vec![String::from("../plugin.d.ts")],
            unread: Vec::new(),
        }
    );

    let state = case.prepare();
    assert!(Path::new(&case.build_info()).exists());
    assert!(
        !state
            .reused_stale_diagnostics(&case.build_info(), &case.project())
            .unwrap()
    );
}
