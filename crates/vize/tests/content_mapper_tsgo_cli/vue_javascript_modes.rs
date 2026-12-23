//! `tsc` checks a JavaScript SFC by its own options through the mapper.

use std::path::PathBuf;

use vize_l0::{String, cstr};

use super::{TSGO_ENV, check_project, install_mapper_manifest, output_text, workspace_root};
use crate::support::vue_javascript_modes::{MODES, expected, link_vue, write};

#[test]
fn every_mode_reports_what_vue_tsc_reports() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    let cases = workspace_root().join("target/vize-tests/tests");
    std::fs::create_dir_all(&cases).unwrap();
    let project = tempfile::Builder::new()
        .prefix("content-mapper-vue-javascript-modes-")
        .tempdir_in(cases)
        .unwrap();
    install_mapper_manifest(project.path());
    link_vue(project.path(), &workspace_root());
    for mode in MODES {
        write(
            project.path(),
            mode,
            r#", "contentMappers": [{ "package": "vize", "extensions": [".vue"] }]"#,
        );
        let checked = check_project(&tsgo, project.path(), "tsconfig.json");
        let output = output_text(&checked);
        // `path(line,column): error TScode: message`; a continuation is indented.
        let mut rows = std::str::from_utf8(&checked.stdout)
            .unwrap()
            .lines()
            .filter(|line| !line.is_empty() && !line.starts_with(' '))
            .map(|line| {
                let (path, rest) = line.split_once('(').unwrap_or_else(|| panic!("{output}"));
                let (position, rest) = rest.split_once("): error ").unwrap();
                cstr!("{path}:{} {rest}", position.replace(',', ":"))
            })
            .collect::<Vec<String>>();
        rows.sort();
        assert_eq!(rows, expected(mode), "{}: {output}", mode.name);
    }
}
