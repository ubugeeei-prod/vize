//! A component whose props are a union keeps one instance type, so an app with
//! hundreds of `ComponentCustomProperties` can still mount it.
//!
//! [`EXPECTED`] is what `vue-tsc` reports for these sources, at every member
//! count: the instance shows the props all branches share and does not narrow
//! by a discriminant, while `$props` stays the union.

use super::{
    Command, PathBuf, TSGO_ENV, check_project, install_mapper_manifest, install_vue_package,
};
use std::fmt::Write;

macro_rules! fixture {
    ($name:literal) => {
        (
            concat!("src/", $name),
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/union-props-instance/src/",
                $name,
                ".txt"
            )),
        )
    };
}

const FILES: [(&str, &str); 8] = [
    fixture!("Field.vue"),
    fixture!("Generic.vue"),
    fixture!("Host.vue"),
    fixture!("Plain.vue"),
    fixture!("Shape.vue"),
    fixture!("Unresolved.vue"),
    fixture!("mount.ts"),
    fixture!("probe.ts"),
];

const CONFIG: &str = r#"{
  "compilerOptions": { "target": "ESNext", "module": "ESNext", "moduleResolution": "bundler", "strict": true, "skipLibCheck": true, "noEmit": true, "types": [] },
  "include": ["src"],
  "contentMappers": [{ "package": "vize", "extensions": [".vue"] }]
}"#;

const EXPECTED: &[(&str, u64, u64, u64)] = &[
    ("src/Host.vue", 7, 7, 2322),
    ("src/Host.vue", 8, 7, 2322),
    ("src/Host.vue", 14, 4, 2345),
    ("src/Host.vue", 15, 4, 2345),
    ("src/Host.vue", 16, 11, 2322),
    ("src/probe.ts", 9, 25, 2322),
    ("src/probe.ts", 10, 16, 2322),
    ("src/probe.ts", 12, 27, 2322),
    ("src/probe.ts", 15, 25, 2322),
    ("src/probe.ts", 16, 14, 2322),
    ("src/probe.ts", 19, 14, 2322),
    ("src/probe.ts", 20, 14, 2322),
    ("src/probe.ts", 21, 7, 2540),
    ("src/probe.ts", 23, 1, 2722),
    ("src/probe.ts", 24, 14, 2322),
    ("src/probe.ts", 25, 14, 2322),
    ("src/probe.ts", 26, 14, 2322),
    ("src/probe.ts", 27, 7, 2339),
    ("src/probe.ts", 28, 31, 2339),
    ("src/probe.ts", 30, 14, 2339),
    ("src/probe.ts", 32, 7, 2540),
    ("src/probe.ts", 33, 14, 2322),
    ("src/Unresolved.vue", 2, 30, 2307),
];

/// Nuxt's shape: one untyped plugin adds the pattern key, and every
/// auto-import adds a member.
fn custom_properties(count: usize) -> std::string::String {
    let mut text = std::string::String::from(
        "export {}\n\ntype Decorate<T extends Record<string, any>> = { [K in keyof T as K extends string ? `$${K}` : never]: T[K] }\n\ndeclare module 'vue' {\n  interface ComponentCustomProperties extends Decorate<Record<string, any>> {}\n  interface ComponentCustomProperties {\n",
    );
    for index in 0..count {
        writeln!(text, "    readonly autoImport{index}: string").unwrap();
    }
    text.push_str("  }\n}\n");
    text
}

type Row = (std::string::String, u64, u64, u64);

/// `src/a.ts(1,2): error TS3: …`
fn mapper_rows(stdout: &str) -> Vec<Row> {
    stdout
        .lines()
        .filter_map(|line| {
            let (location, rest) = line.split_once("): error TS")?;
            let (file, position) = location.rsplit_once('(')?;
            let (line, column) = position.split_once(',')?;
            let (code, _) = rest.split_once(':')?;
            Some((
                file.to_owned(),
                line.parse().unwrap(),
                column.parse().unwrap(),
                code.parse().unwrap(),
            ))
        })
        .collect()
}

/// `error:1:2 [TS3] …`
fn check_rows(json: &serde_json::Value) -> Vec<Row> {
    let mut rows = Vec::new();
    for file in json["files"].as_array().unwrap() {
        let path = file["file"].as_str().unwrap().replace('\\', "/");
        let at = path.rfind("src/").unwrap();
        for diagnostic in file["diagnostics"].as_array().unwrap() {
            let text = diagnostic.as_str().unwrap();
            let (location, rest) = text.split_once(" [TS").unwrap();
            let mut position = location.split(':').skip(1);
            rows.push((
                path[at..].to_owned(),
                position.next().unwrap().parse().unwrap(),
                position.next().unwrap().parse().unwrap(),
                rest.split_once(']').unwrap().0.parse().unwrap(),
            ));
        }
    }
    rows
}

#[test]
fn union_props_mount_beside_hundreds_of_custom_properties() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    let project = tempfile::tempdir().unwrap();
    let root = project.path();
    std::fs::create_dir(root.join("src")).unwrap();
    for (path, content) in FILES {
        std::fs::write(root.join(path), content).unwrap();
    }
    std::fs::write(root.join("tsconfig.json"), CONFIG).unwrap();
    install_mapper_manifest(root);
    install_vue_package(root);
    let mut expected = EXPECTED
        .iter()
        .map(|&(file, line, column, code)| (file.to_owned(), line, column, code))
        .collect::<Vec<Row>>();
    expected.sort();

    for count in [20, 400, 1000] {
        std::fs::write(
            root.join("src/custom-properties.d.ts"),
            custom_properties(count),
        )
        .unwrap();
        let output = check_project(&tsgo, root, "tsconfig.json");
        let stdout = std::str::from_utf8(&output.stdout).unwrap();
        let mut rows = mapper_rows(stdout);
        rows.sort();
        assert_eq!(rows, expected, "content mapper, {count} members: {stdout}");
        eprintln!(
            "union props, content mapper, {count} members: {} rows match",
            rows.len()
        );

        let output = Command::new(env!("CARGO_BIN_EXE_vize"))
            .current_dir(root)
            .env("CORSA_PATH", &tsgo)
            .args(["check", "--no-config", "--tsconfig", "tsconfig.json"])
            .args(["--format", "json"])
            .output()
            .unwrap();
        let json: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
        let mut rows = check_rows(&json);
        rows.sort();
        assert_eq!(rows, expected, "vize check, {count} members: {json}");
        eprintln!(
            "union props, vize check, {count} members: {} rows match",
            rows.len()
        );
    }
}
