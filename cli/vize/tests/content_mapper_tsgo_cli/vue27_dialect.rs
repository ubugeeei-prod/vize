//! A project whose `vueCompilerOptions.target` is 2.7 is checked in the Vue 2.7
//! dialect against the real `vue@2.7.16` types, as `vize check` checks it.

use std::path::{Path, PathBuf};

use sha2::Digest as _;
use vize_shared_lib::String as CompactString;

use super::{TSGO_ENV, check_project, install_mapper_manifest, output_text, workspace_root};

const FIXTURE: &str = "tests/_fixtures/differential/typechecker/content-mapper-vue27-dialect";

/// The files, positions and codes vue-tsc 3.3.14 reports for the broken
/// components. Both print the listener's own signature; vue-tsc's returns
/// `void` where Vize's returns `unknown`.
const BROKEN: [&str; 7] = [
    "src/App.vue(13,13): error TS2322: Type 'string' is not assignable to type 'number'.",
    "src/App.vue(14,27): error TS2322: Type '(id: string) => string' is not assignable to type '(id: number) => unknown'.",
    "src/App.vue(15,37): error TS2339: Property 'nope' does not exist on type 'string'.",
    "src/Child.vue(16,42): error TS2339: Property 'gone' does not exist on type 'string'.",
    "src/Setup.vue(6,30): error TS18048: 'props.size' is possibly 'undefined'.",
    "src/Setup.vue(9,44): error TS2345: Argument of type 'string' is not assignable to parameter of type 'number'.",
    "src/Setup.vue(9,83): error TS2551: Property 'toFixed' does not exist on type 'string'. Did you mean 'fixed'?",
];

fn fixture(name: &str) -> CompactString {
    std::fs::read_to_string(workspace_root().join(FIXTURE).join(name))
        .unwrap()
        .into()
}

/// A project on the installed `vue@2.7.16`, with the components of `suffix`.
fn project(suffix: &str, newline: &str) -> tempfile::TempDir {
    let project = tempfile::tempdir().unwrap();
    std::fs::create_dir(project.path().join("src")).unwrap();
    std::fs::write(
        project.path().join("tsconfig.json"),
        fixture("tsconfig.json.txt").as_bytes(),
    )
    .unwrap();
    for name in ["App", "Child", "Setup"] {
        let source =
            fixture(&vize_shared_lib::cstr!("{name}{suffix}.vue.txt")).replace('\n', newline);
        std::fs::write(
            project
                .path()
                .join(vize_shared_lib::cstr!("src/{name}.vue").as_str()),
            source,
        )
        .unwrap();
    }
    install_mapper_manifest(project.path());
    install_vue27(&project.path().join("node_modules"));
    project
}

/// `vue@2.7.16` as published: its manifest and every `types/*.d.ts`, each
/// checked against the recorded digest, beside the workspace's `csstype`.
fn install_vue27(modules: &Path) {
    let provenance: serde_json::Value =
        serde_json::from_str(&fixture("vue/provenance.json")).unwrap();
    assert_eq!(provenance["version"], "2.7.16");
    let files = provenance["files"].as_object().unwrap();
    assert_eq!(files.len(), 20);
    for (path, file) in files {
        let bytes = std::fs::read(
            workspace_root()
                .join(FIXTURE)
                .join(file["fixture"].as_str().unwrap()),
        )
        .unwrap();
        let digest =
            sha2::Sha256::digest(&bytes)
                .iter()
                .fold(CompactString::default(), |mut hex, byte| {
                    hex.push_str(&vize_shared_lib::cstr!("{byte:02x}"));
                    hex
                });
        assert_eq!(digest, file["sha256"].as_str().unwrap(), "{path}");
        let target = modules.join("vue").join(path);
        std::fs::create_dir_all(target.parent().unwrap()).unwrap();
        std::fs::write(target, bytes).unwrap();
    }
    let store = workspace_root().join("node_modules/.pnpm/csstype@3.2.3/node_modules/csstype");
    assert!(
        store.join("package.json").is_file(),
        "install workspace dependencies"
    );
    #[cfg(unix)]
    std::os::unix::fs::symlink(&store, modules.join("csstype")).unwrap();
    #[cfg(windows)]
    std::os::windows::fs::symlink_dir(&store, modules.join("csstype")).unwrap();
}

fn lines(tsgo: &Path, project: &Path) -> Vec<CompactString> {
    let output = check_project(tsgo, project, "tsconfig.json");
    assert_eq!(output.stderr, b"", "{}", output_text(&output));
    let mut lines = std::str::from_utf8(&output.stdout)
        .unwrap()
        .lines()
        .filter(|line| !line.starts_with(' '))
        .map(|line| CompactString::from(line.replace('\\', "/")))
        .collect::<Vec<_>>();
    assert_eq!(
        output.status.code(),
        Some(if lines.is_empty() { 0 } else { 2 }),
        "{}",
        output_text(&output)
    );
    lines.sort();
    lines
}

#[test]
fn a_vue27_project_is_checked_against_its_vue_types() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    assert!(tsgo.is_file(), "{TSGO_ENV} is not a file");
    for newline in ["\n", "\r\n"] {
        assert_eq!(
            lines(&tsgo, project("", newline).path()),
            Vec::<CompactString>::new(),
            "valid {newline:?}"
        );
        assert_eq!(
            lines(&tsgo, project(".broken", newline).path()),
            BROKEN,
            "broken {newline:?}"
        );
    }
}
