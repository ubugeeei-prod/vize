//! A global that a package declares belongs to the whole program, so a default
//! check must not split files away from the importer that loads the package.
#![cfg(test)]
#![expect(clippy::disallowed_macros, reason = "fixtures use std strings")]
#![expect(clippy::disallowed_types, reason = "fixtures use std strings")]
#![expect(clippy::disallowed_methods, reason = "fixtures use std strings")]

use crate::support::{corsa_requirement, indexed_access::symlink_vue};

use serde_json::{Value, json};
use std::{
    path::{Path, PathBuf},
    process::Command,
};

macro_rules! fixture {
    ($name:literal) => {
        include_str!(concat!(
            "../../../tests/_fixtures/differential/typechecker/package-global-one-program/",
            $name
        ))
    };
}

/// Enough Vue files for three programs of 64 files each, the size at which a
/// default check used to split on any machine with two or more cores.
const PAGES: usize = 200;

fn write(root: &Path, file: &str, source: &str) {
    let path = root.join(file);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, source).unwrap();
}

#[test]
fn default_check_sees_a_package_global_from_every_file() {
    let Some(corsa) = corsa_requirement::required_or_skip::<PathBuf>(None) else {
        return;
    };
    let cores = std::thread::available_parallelism().map_or(1, usize::from);
    if cores < 2 {
        eprintln!("skipping package global case: one core never split a check");
        return;
    }
    let case = tempfile::tempdir().unwrap();
    let root = case.path();
    symlink_vue(&Path::new(env!("CARGO_MANIFEST_DIR")).join("../.."), root);
    let package = "node_modules/globals-pkg";
    write(root, "package.json", r#"{"name":"app","private":true}"#);
    write(root, "tsconfig.json", fixture!("tsconfig.json.txt"));
    write(
        root,
        &format!("{package}/package.json"),
        fixture!("package.json.txt"),
    );
    write(
        root,
        &format!("{package}/dist/index.d.mts"),
        fixture!("index.d.mts.txt"),
    );
    write(
        root,
        &format!("{package}/dist/chunk.d.mts"),
        fixture!("chunk.d.mts.txt"),
    );
    write(root, "src/Loader.vue", fixture!("Loader.vue.txt"));
    write(root, "src/Wrong.vue", fixture!("Wrong.vue.txt"));
    for page in 0..PAGES {
        write(
            root,
            &format!("src/Page{page:03}.vue"),
            fixture!("Page.vue.txt"),
        );
    }

    // A glob selects only the Vue files. A bare directory would also pick up
    // the package's own declarations as inputs and hide the difference.
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(root)
        .env("CORSA_PATH", corsa)
        .env_remove("VIZE_CHECKERS")
        .args(["check", "src/**/*.vue", "--no-config", "--format", "json"])
        .args(["--tsconfig", "tsconfig.json"])
        .output()
        .unwrap();
    let report: Value = serde_json::from_slice(&output.stdout)
        .unwrap_or_else(|error| panic!("{error}: {output:?}"));
    assert_eq!(report["fileCount"], json!(PAGES + 2));
    let reported = report["files"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|file| file["diagnostics"] != json!([]))
        .map(|file| json!([file["file"], file["diagnostics"]]))
        .collect::<Vec<_>>();
    assert_eq!(
        Value::from(reported),
        json!([[
            "src/Wrong.vue",
            ["error:2:7 [TS2322] Type 'string' is not assignable to type 'number'."]
        ]])
    );
}
