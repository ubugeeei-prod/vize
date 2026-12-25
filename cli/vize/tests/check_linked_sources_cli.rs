//! A source selected through a link keeps its authored path, as in tsc: its
//! relative imports start there, and diagnostics name that path.
#![cfg(all(test, unix))]
#![expect(clippy::disallowed_macros, reason = "fixtures use std strings")]
#![expect(clippy::disallowed_types, reason = "fixtures use std strings")]
#![expect(clippy::disallowed_methods, reason = "fixtures use std strings")]

use crate::support::{corsa_requirement, indexed_access::symlink_vue};

use serde_json::Value;
use std::{
    os::unix::fs::symlink,
    path::{Path, PathBuf},
    process::Command,
};

macro_rules! fixture {
    ($name:literal) => {
        include_str!(concat!(
            "../../../tests/_fixtures/differential/typechecker/linked-source-identity/",
            $name
        ))
    };
}

struct Case {
    name: &'static str,
    include: &'static str,
    files: &'static [(&'static str, &'static str)],
    links: &'static [(&'static str, &'static str)],
    /// The files tsc reports, with the positions and codes of its errors.
    errors: &'static [&'static str],
}

const BAD: &str = "export const bad: number = 'x';";

const CASES: &[Case] = &[
    Case {
        name: "a parent import starts at the link",
        include: r#"["src"]"#,
        files: &[
            (
                "app/shared/main.ts",
                "import { value } from '../value'; export const n: number = value;",
            ),
            ("app/src/value.ts", "export const value: number = 1;"),
        ],
        links: &[("../shared", "app/src/a")],
        errors: &[],
    },
    Case {
        name: "a file beside the target is not the import",
        include: r#"["src", "value.ts"]"#,
        files: &[
            (
                "app/shared/main.ts",
                "import { value } from '../value'; export const n: number = value;",
            ),
            ("app/src/value.ts", "export const value: number = 1;"),
            ("app/value.ts", "export const value: string = 'x';"),
        ],
        links: &[("../shared", "app/src/a")],
        errors: &[],
    },
    Case {
        name: "an unselected import is found from the link",
        include: r#"["src/a/**/*.ts"]"#,
        files: &[
            ("app/shared/main.ts", "import '../broken'; export {};"),
            ("app/src/broken.ts", BAD),
            ("app/broken.ts", "export {};"),
        ],
        links: &[("../shared", "app/src/a")],
        errors: &["src/broken.ts:1:14 TS2322"],
    },
    Case {
        name: "a linked file leaves the project beside an alias of its directory",
        include: r#"["src"]"#,
        files: &[("external.ts", BAD), ("app/src/z/.keep", "")],
        links: &[
            ("z", "app/src/a"),
            ("../../../external.ts", "app/src/z/count.ts"),
        ],
        errors: &["src/a/count.ts:1:14 TS2322"],
    },
    Case {
        name: "a linked file outside the project is reported at its link",
        include: r#"["src"]"#,
        files: &[("external.ts", BAD), ("app/src/z/.keep", "")],
        links: &[("../../../external.ts", "app/src/z/count.ts")],
        errors: &["src/z/count.ts:1:14 TS2322"],
    },
    Case {
        name: "a directory selected twice is checked once",
        include: r#"["src", "shared"]"#,
        files: &[("app/shared/main.ts", BAD), ("app/src/.keep", "")],
        links: &[("../shared", "app/src/a")],
        errors: &["shared/main.ts:1:14 TS2322"],
    },
    Case {
        name: "an import of the target is a second source",
        include: r#"["src"]"#,
        files: &[
            (
                "app/shared/main.ts",
                "import { value } from '../value'; export const bad: number = value;",
            ),
            ("app/value.ts", "export const value = 2;"),
            ("app/src/value.ts", "export const value = 'src';"),
            (
                "app/src/x.ts",
                "import { bad } from '../shared/main'; import { bad as linked } from './a/main';\nexport const both: string = bad ?? linked;",
            ),
        ],
        links: &[("../shared", "app/src/a")],
        errors: &["src/a/main.ts:1:48 TS2322", "src/x.ts:2:14 TS2322"],
    },
    Case {
        name: "linked data, declarations and scripts resolve from the link",
        include: r#"["src"]"#,
        files: &[
            ("app/shared/data.json", r#"{"n":1}"#),
            ("app/src/up.json", r#"{"n":"s"}"#),
            ("app/shared/types.d.ts", "export interface T { n: number }"),
            ("app/src/up.d.ts", "export interface U { n: string }"),
            ("app/shared/script.js", "export const j = 1;"),
            (
                "app/shared/main.ts",
                "import d from './data.json';\nimport u from '../up.json';\nimport type { T } from './types';\nimport type { U } from '../up';\nimport { j } from './script';\nexport const a: T = d;\nexport const b: T = u;\nexport const c: U = u;\nexport const e: string = j;",
            ),
        ],
        links: &[("../shared", "app/src/a")],
        errors: &["src/a/main.ts:7:14 TS2322", "src/a/main.ts:9:14 TS2322"],
    },
    Case {
        name: "a selected file brings its neighbors under the link",
        include: r#"["src/a/main.ts"]"#,
        files: &[
            (
                "app/shared/main.ts",
                "import './side'; import '../up'; export {};",
            ),
            ("app/shared/side.ts", BAD),
            ("app/src/up.ts", BAD),
        ],
        links: &[("../shared", "app/src/a")],
        errors: &["src/a/side.ts:1:14 TS2322", "src/up.ts:1:14 TS2322"],
    },
    Case {
        name: "a workspace package keeps its physical path",
        include: r#"["src"]"#,
        files: &[
            (
                "packages/ui/package.json",
                r#"{"name":"ui","type":"module","exports":"./src/index.ts"}"#,
            ),
            (
                "packages/ui/src/index.ts",
                "export { value } from './value';",
            ),
            ("packages/ui/src/value.ts", "export const value = 1;"),
            ("app/node_modules/.keep", ""),
            (
                "app/shared/main.ts",
                "import { value } from 'ui'; import { own } from '../own'; export const bad: string = value + own;",
            ),
            (
                "app/src/own.ts",
                "import { value } from 'ui'; export const own: number = value;",
            ),
        ],
        links: &[
            ("../shared", "app/src/a"),
            ("../../packages/ui", "app/node_modules/ui"),
        ],
        errors: &["src/a/main.ts:1:72 TS2322"],
    },
];

fn write(root: &Path, file: &str, source: &str) {
    let path = root.join(file);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, source).unwrap();
}

fn project(include: &str, files: &[(&str, &str)], links: &[(&str, &str)]) -> tempfile::TempDir {
    let case = tempfile::tempdir().unwrap();
    for (file, source) in files {
        write(case.path(), file, source);
    }
    for (target, link) in links {
        symlink(target, case.path().join(link)).unwrap();
    }
    write(
        case.path(),
        "app/tsconfig.json",
        &format!(
            r#"{{"compilerOptions":{{"strict":true,"noEmit":true,"module":"esnext","moduleResolution":"bundler","target":"esnext","types":[],"resolveJsonModule":true,"allowJs":true}},"include":{include}}}"#
        ),
    );
    case
}

/// `file:line:column TScode` for each top-level error tsc prints.
fn tsc_errors(corsa: &Path, app: &Path) -> Vec<String> {
    let output = Command::new(corsa)
        .current_dir(app)
        .args(["-p", "tsconfig.json", "--pretty", "false"])
        .output()
        .unwrap();
    let mut errors: Vec<String> = String::from_utf8(output.stdout)
        .unwrap()
        .lines()
        .filter_map(|line| {
            let (place, message) = line.split_once("): error ")?;
            let (file, position) = place.split_once('(')?;
            let code = message.split(':').next()?;
            Some(format!("{file}:{} {code}", position.replace(',', ":")))
        })
        .collect();
    errors.sort();
    errors
}

/// The same rows from `vize check`, with one report entry per file.
fn vize_errors(corsa: &Path, app: &Path) -> Vec<String> {
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(app)
        .env("CORSA_PATH", corsa)
        .args(["check", "--no-config", "--format", "json"])
        .args(["--tsconfig", "tsconfig.json"])
        .output()
        .unwrap();
    let report: Value = serde_json::from_slice(&output.stdout)
        .unwrap_or_else(|error| panic!("{error}: {output:?}"));
    let files = report["files"].as_array().unwrap();
    let mut names: Vec<&str> = files
        .iter()
        .map(|file| file["file"].as_str().unwrap())
        .collect();
    names.sort_unstable();
    let listed = names.len();
    names.dedup();
    assert_eq!(names.len(), listed, "a file is listed twice: {report}");
    let mut errors: Vec<String> = files
        .iter()
        .flat_map(|file| {
            file["diagnostics"]
                .as_array()
                .unwrap()
                .iter()
                .map(|diagnostic| {
                    let text = diagnostic.as_str().unwrap();
                    let (position, message) = text
                        .strip_prefix("error:")
                        .and_then(|text| text.split_once(" ["))
                        .unwrap_or_else(|| panic!("unexpected diagnostic {text}"));
                    let code = message.split(']').next().unwrap();
                    format!("{}:{position} {code}", file["file"].as_str().unwrap())
                })
        })
        .collect();
    errors.sort();
    errors
}

#[test]
fn linked_sources_report_what_tsc_reports() {
    let Some(corsa) = corsa_requirement::required_or_skip::<PathBuf>(None) else {
        return;
    };
    for case in CASES {
        let directory = project(case.include, case.files, case.links);
        let app = directory.path().join("app");
        assert_eq!(tsc_errors(&corsa, &app), case.errors, "tsc: {}", case.name);
        assert_eq!(
            vize_errors(&corsa, &app),
            case.errors,
            "vize: {}",
            case.name
        );
    }
}

/// vue-tsc 3 reports these positions for the same project.
#[test]
fn a_linked_component_resolves_and_is_imported_from_its_link() {
    let Some(corsa) = corsa_requirement::required_or_skip::<PathBuf>(None) else {
        return;
    };
    let directory = project(
        r#"["src"]"#,
        &[
            ("app/shared/Comp.vue", fixture!("Comp.vue.txt")),
            ("app/shared/Child.vue", fixture!("Child.vue.txt")),
            ("app/src/Outer.vue", fixture!("Outer.vue.txt")),
            ("app/src/types.ts", fixture!("types.ts.txt")),
            ("app/src/value.ts", fixture!("value.ts.txt")),
            ("app/src/main.ts", fixture!("main.ts.txt")),
        ],
        &[("../shared", "app/src/a")],
    );
    let app = directory.path().join("app");
    symlink_vue(&Path::new(env!("CARGO_MANIFEST_DIR")).join("../.."), &app);
    assert_eq!(
        vize_errors(&corsa, &app),
        [
            "src/a/Child.vue:4:20 TS2339",
            "src/a/Comp.vue:7:7 TS2322",
            "src/a/Comp.vue:9:38 TS2322",
            "src/a/Comp.vue:9:78 TS2322",
            "src/main.ts:2:57 TS2322",
        ]
    );
}
