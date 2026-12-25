//! Project-level contracts of the Content Mapper: JSX scripts, aliases, CSS
//! modules and related information. Each contract is checked through the exact
//! host as authored, broken, malformed and repaired, with LF and CRLF sources.
//! vue-tsc reports the same files, positions and codes unless a test says not.

use std::path::{Path, PathBuf};

use serde_json::{Value, json};
use vize_shared_lib::String as CompactString;

use super::{TSGO_ENV, check_project, install_mapper_manifest, install_vue_package, output_text};

mod aliases;
mod css_modules;
mod jsx_scripts;
mod related_information;

fn host() -> Option<PathBuf> {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact Content Mapper project contracts: {TSGO_ENV} is not set");
        return None;
    };
    assert!(
        tsgo.is_file(),
        "{TSGO_ENV} is not a file: {}",
        tsgo.display()
    );
    Some(tsgo)
}

/// Writes one project. `options` extends the compiler options and `vue` is the
/// `vueCompilerOptions` object.
fn project(
    files: &[(&str, &str)],
    newline: &str,
    options: &Value,
    vue: &Value,
) -> tempfile::TempDir {
    let project = tempfile::tempdir().unwrap();
    for (name, source) in files {
        let path = project.path().join(name);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, source.replace('\n', newline)).unwrap();
    }
    let mut config = json!({
        "compilerOptions": {
            "strict": true, "target": "ES2022", "module": "ESNext",
            "moduleResolution": "Bundler", "skipLibCheck": true, "noEmit": true,
            "types": [], "lib": ["ES2022", "DOM"]
        },
        "vueCompilerOptions": vue,
        "include": ["src"],
        "contentMappers": [{ "package": "vize", "extensions": [".vue"] }]
    });
    for (name, value) in options.as_object().unwrap() {
        config["compilerOptions"][name] = value.clone();
    }
    std::fs::write(
        project.path().join("tsconfig.json"),
        serde_json::to_vec_pretty(&config).unwrap(),
    )
    .unwrap();
    install_mapper_manifest(project.path());
    install_vue_package(project.path());
    project
}

/// Every output line of one check, sorted, with the exit status it implies.
fn check(tsgo: &Path, project: &Path) -> Vec<CompactString> {
    let output = check_project(tsgo, project, "tsconfig.json");
    assert_eq!(output.stderr, b"", "{}", output_text(&output));
    let mut lines = std::str::from_utf8(&output.stdout)
        .unwrap()
        .lines()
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
