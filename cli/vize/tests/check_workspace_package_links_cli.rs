//! Workspace packages that import each other through installed links: one
//! module identity per package, also when a package changes between two checks.
#![cfg(test)]
#![expect(clippy::disallowed_macros, reason = "fixtures use std strings")]
#![expect(clippy::disallowed_types, reason = "fixtures use std strings")]
#![expect(clippy::disallowed_methods, reason = "fixtures use std strings")]

use crate::support::{corsa_path, corsa_requirement, vue_stub};

use serde_json::Value;
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
};

const NEW: &str = "<script setup lang=\"ts\">\ndefineProps<{ must: string }>()\n</script>\n<template><i /></template>\n";
const USE: &str = "<script setup lang=\"ts\">\nimport { New } from '@w/p1'\n</script>\n<template><New /></template>\n";

fn write(root: &Path, file: &str, source: &str) {
    let path = root.join(file);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, source).unwrap();
}

/// What pnpm installs: a relative link, or a junction on Windows.
fn install(root: &Path, importer: &str, package: &str) {
    let scope = root.join(format!("packages/{importer}/node_modules/@w"));
    fs::create_dir_all(&scope).unwrap();
    let link = scope.join(package);
    #[cfg(unix)]
    std::os::unix::fs::symlink(format!("../../../{package}"), link).unwrap();
    #[cfg(windows)]
    junction::create(root.join("packages").join(package), link).unwrap();
}

fn workspace(root: &Path) {
    vue_stub::install_vue_jsx_type_stub(root);
    write(root, "package.json", r#"{"private":true}"#);
    write(root, "pnpm-workspace.yaml", "packages: ['packages/*']\n");
    write(
        root,
        "tsconfig.json",
        r#"{"compilerOptions":{"strict":true,"noEmit":true,"skipLibCheck":true,"target":"esnext","module":"esnext","moduleResolution":"bundler","types":[]},"include":["packages/*/src"]}"#,
    );
    for package in ["p1", "p2", "p3"] {
        write(
            root,
            &format!("packages/{package}/package.json"),
            &format!(r#"{{"name":"@w/{package}","type":"module","exports":"./src/index.ts"}}"#),
        );
    }
    // A component that stays, so the package always has generated sources.
    write(
        root,
        "packages/p1/src/Kept.vue",
        "<template><b /></template>\n",
    );
    write(
        root,
        "packages/p1/src/index.ts",
        "export { default as Kept } from './Kept.vue';\nexport const one = 1;\n",
    );
    write(root, "packages/p2/src/index.ts", "export * from '@w/p1';\n");
    write(
        root,
        "packages/p3/src/index.ts",
        "import { one } from '@w/p2';\nexport const three: number = one;\n",
    );
    install(root, "p2", "p1");
    install(root, "p3", "p2");
}

fn corsa() -> Option<String> {
    corsa_requirement::required_or_skip::<String>(corsa_path::resolve(
        &Path::new(env!("CARGO_MANIFEST_DIR")).join("../.."),
    ))
}

/// `file:line:column TScode` for each error, in report order by file.
fn check(root: &Path, corsa: &str, cache: &Path) -> Vec<String> {
    let mut command = Command::new(env!("CARGO_BIN_EXE_vize"));
    command
        .current_dir(root)
        .env("CORSA_PATH", corsa)
        .env("VIZE_CANON_CACHE_ROOT", cache);
    for name in ["HOME", "XDG_CACHE_HOME", "LOCALAPPDATA", "USERPROFILE"] {
        command.env(name, cache);
    }
    let output = command
        .args(["check", "--no-config", "--tsconfig", "tsconfig.json"])
        .args(["--format", "json"])
        .output()
        .unwrap();
    let report: Value = serde_json::from_slice(&output.stdout)
        .unwrap_or_else(|error| panic!("{error}: {output:?}"));
    let mut errors = Vec::new();
    for file in report["files"].as_array().unwrap() {
        let name = file["file"].as_str().unwrap().replace('\\', "/");
        for diagnostic in file["diagnostics"].as_array().unwrap() {
            let text = diagnostic.as_str().unwrap().replace(" [", " ");
            let place = text.split(']').next().unwrap();
            errors.push(format!("{name}:{}", place.replacen("error:", "", 1)));
        }
    }
    errors.sort();
    errors
}

#[test]
fn a_kept_cache_follows_added_renamed_and_deleted_components() {
    let Some(corsa) = corsa() else {
        return;
    };
    let directory = tempfile::tempdir().unwrap();
    let root = vize_shared_lib::path::canonicalize_non_verbatim(directory.path()).join("work");
    let caches = tempfile::tempdir().unwrap();
    let kept = caches.path().join("kept");
    fs::create_dir_all(&kept).unwrap();
    workspace(&root);
    let component = |name: &str| -> PathBuf { root.join("packages/p1/src").join(name) };
    let step = |name: &str, expected: &[&str]| {
        let fresh = caches.path().join(name);
        fs::create_dir_all(&fresh).unwrap();
        assert_eq!(check(&root, &corsa, &fresh), expected, "{name}, no cache");
        assert_eq!(check(&root, &corsa, &kept), expected, "{name}, kept cache");
    };

    step("start", &[]);

    write(&root, "packages/p1/src/New.vue", NEW);
    write(
        &root,
        "packages/p1/src/index.ts",
        "export { default as Kept } from './Kept.vue';\nexport const one = 1;\nexport { default as New } from './New.vue';\n",
    );
    write(&root, "packages/p2/src/Use.vue", USE);
    step("add", &["packages/p2/src/Use.vue:4:12 TS2345"]);

    fs::rename(component("New.vue"), component("Newer.vue")).unwrap();
    step("rename", &["packages/p1/src/index.ts:3:32 TS2307"]);

    write(
        &root,
        "packages/p1/src/index.ts",
        "export { default as Kept } from './Kept.vue';\nexport const one = 1;\nexport { default as New } from './Newer.vue';\n",
    );
    step("export", &["packages/p2/src/Use.vue:4:12 TS2345"]);

    fs::remove_file(component("Newer.vue")).unwrap();
    step("delete", &["packages/p1/src/index.ts:3:32 TS2307"]);

    write(
        &root,
        "packages/p2/node_modules/@w/p1/src/Newer.vue",
        &NEW.replace("must: string", "must?: string"),
    );
    step("restore", &[]);
}

/// `Color` has a private member, so a second copy of its module would make the
/// call an error. tsc accepts it: both imports end at the same file.
#[test]
fn a_package_that_imports_itself_by_name_keeps_one_identity() {
    let Some(corsa) = corsa() else {
        return;
    };
    let directory = tempfile::tempdir().unwrap();
    let root = vize_shared_lib::path::canonicalize_non_verbatim(directory.path()).join("work");
    let cache = tempfile::tempdir().unwrap();
    workspace(&root);
    write(
        &root,
        "packages/p1/package.json",
        r#"{"name":"@w/p1","type":"module","main":"src/index.ts"}"#,
    );
    write(&root, "packages/p1/src/New.vue", NEW);
    write(
        &root,
        "packages/p1/src/color.ts",
        "export class Color {\n  private hue = 0;\n  read() { return this.hue; }\n}\n",
    );
    write(
        &root,
        "packages/p1/src/paint.ts",
        "import { Color } from './color';\nexport const paint = (color: Color) => color.read();\n",
    );
    write(
        &root,
        "packages/p1/src/index.ts",
        "import { Color } from './color';\nimport { paint } from '@w/p1/src/paint';\nexport { default as New } from './New.vue';\nexport const one: number = paint(new Color());\n",
    );
    // The root depends on the package, so its own name leads back to it.
    let install = root.join("node_modules/@w/p1");
    fs::create_dir_all(install.parent().unwrap()).unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink("../../packages/p1", install).unwrap();
    #[cfg(windows)]
    junction::create(root.join("packages/p1"), install).unwrap();
    assert_eq!(check(&root, &corsa, cache.path()), [""; 0]);
    assert_eq!(check(&root, &corsa, cache.path()), [""; 0]);
}
