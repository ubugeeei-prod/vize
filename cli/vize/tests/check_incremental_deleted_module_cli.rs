//! Warm `vize check` runs reuse Corsa's build info. A deleted module leaves the
//! text of its importers as it was, yet the files behind a re-export of it must
//! be checked again, exactly like in a cold run. The re-export is written the
//! way its declaration is emitted; only then does Corsa see no change in it.
#![cfg(test)]
#![expect(clippy::disallowed_types, reason = "fixtures use std strings")]
#![expect(clippy::disallowed_methods, reason = "fixtures use std strings")]

use crate::support::{corsa_path, corsa_requirement, vue_stub};

use std::{fs, path::Path, process::Command};

macro_rules! fixture {
    ($name:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/incremental-deleted-module/",
            $name
        ))
    };
}

const TSCONFIG: &str = r#"{
  "compilerOptions": { "strict": true, "target": "ES2022", "module": "ESNext", "moduleResolution": "bundler", "noEmit": true },
  "include": ["src/**/*"]
}"#;

fn check(root: &Path, corsa_path: &str) -> Vec<String> {
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(root)
        .env("CORSA_PATH", corsa_path)
        .args(["check", "--format", "json"])
        .output()
        .unwrap();
    let json: serde_json::Value = serde_json::from_slice(&output.stdout)
        .unwrap_or_else(|error| panic!("check output is not JSON: {error}\n{output:?}"));
    let mut codes = Vec::new();
    for file in json["files"].as_array().unwrap() {
        for diagnostic in file["diagnostics"].as_array().unwrap() {
            let code = diagnostic.as_str().unwrap().split(']').next().unwrap();
            let file = file["file"].as_str().unwrap().replace('\\', "/");
            codes.push([file.as_str(), code].join(" "));
        }
    }
    codes.sort();
    codes
}

#[test]
fn a_deleted_module_rechecks_the_files_behind_its_re_export() {
    let repository = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let Some(corsa_path) =
        corsa_requirement::required_or_skip::<String>(corsa_path::resolve(&repository))
    else {
        return;
    };
    let directory = tempfile::tempdir().unwrap();
    let root = vize_shared_lib::path::canonicalize_non_verbatim(directory.path());
    let module = root.join("src/names.ts");
    vue_stub::install_vue_jsx_type_stub(&root);
    fs::create_dir_all(root.join("src")).unwrap();
    fs::write(root.join("tsconfig.json"), TSCONFIG).unwrap();
    fs::write(root.join("src/use.ts"), fixture!("use.ts.txt")).unwrap();
    fs::write(root.join("src/index.ts"), fixture!("index.ts.txt")).unwrap();
    fs::write(&module, fixture!("names.ts.txt")).unwrap();

    let whole = ["src/use.ts error:2:14 [TS2322"];
    let deleted = [
        "src/index.ts error:1:15 [TS2307",
        "src/use.ts error:1:10 [TS2305",
    ];
    assert_eq!(check(&root, &corsa_path), whole, "all files");
    fs::remove_file(&module).unwrap();
    assert_eq!(check(&root, &corsa_path), deleted, "deleted");
    assert_eq!(check(&root, &corsa_path), deleted, "unchanged");
    fs::write(&module, fixture!("names.ts.txt")).unwrap();
    assert_eq!(check(&root, &corsa_path), whole, "restored");
}
