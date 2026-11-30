//! A project whose `vueCompilerOptions.target` is 2.7 is checked in the Vue 2.7
//! dialect against the real `vue@2.7.16` types, as `vize check` checks it.

use std::path::{Path, PathBuf};

use vize_l0::String as CompactString;

use super::{TSGO_ENV, check_project, install_mapper_manifest, output_text, workspace_root};

const FIXTURE: &str = "tests/_fixtures/differential/typechecker/content-mapper-vue27-dialect";

/// The files, positions and codes vue-tsc 3.3.14 reports for the broken
/// components. vue-tsc names the listener type `(id: number) => void`.
const BROKEN: [&str; 7] = [
    "src/App.vue(13,13): error TS2322: Type 'string' is not assignable to type 'number'.",
    "src/App.vue(14,27): error TS2322: Type '(id: string) => string' is not assignable to type '__Setup_11_pick_listener'.",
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
        let source = fixture(&vize_l0::cstr!("{name}{suffix}.vue.txt")).replace('\n', newline);
        std::fs::write(
            project
                .path()
                .join(vize_l0::cstr!("src/{name}.vue").as_str()),
            source,
        )
        .unwrap();
    }
    install_mapper_manifest(project.path());
    let vue = workspace_root()
        .join("tests/node_modules/vue-runtime-2-7")
        .canonicalize()
        .expect("install workspace dependencies for the Vue 2.7 runtime");
    let manifest: serde_json::Value =
        serde_json::from_slice(&std::fs::read(vue.join("package.json")).unwrap()).unwrap();
    assert_eq!(manifest["version"], "2.7.16");
    #[cfg(unix)]
    std::os::unix::fs::symlink(&vue, project.path().join("node_modules/vue")).unwrap();
    #[cfg(windows)]
    std::os::windows::fs::symlink_dir(&vue, project.path().join("node_modules/vue")).unwrap();
    project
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
