//! A tsconfig kept apart from its sources (a tooling directory whose
//! `include` reaches into the application) qualifies the shared helper SDK
//! from its own `node_modules`, but TypeScript resolves the generated
//! `vize/*` imports from each SFC. Sources that cannot reach that SDK keep
//! inline helpers instead of failing with TS2307; sources that can still
//! share them.

use std::path::Path;
use std::process::Output;

use super::{
    TSGO_ENV, assert_success, install_mapper_manifest, install_vue_package, output_text, run_tsgo,
    workspace_root,
};

macro_rules! reported {
    ($path:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/content-mapper-shared-helper-scope/",
            $path,
            ".txt"
        ))
    };
}

/// The reporter's project, file for file.
const REPORTED: [(&str, &str); 6] = [
    ("tools/package.json", reported!("tools/package.json")),
    ("tools/tsconfig.json", reported!("tools/tsconfig.json")),
    ("app/package.json", reported!("app/package.json")),
    ("app/src/Child.vue", reported!("app/src/Child.vue")),
    ("app/src/App.vue", reported!("app/src/App.vue")),
    ("app/src/main.ts", reported!("app/src/main.ts")),
];

/// The helper declarations a shared projection loads from the SDK.
const SHARED_SDK_FILES: [&str; 15] = [
    "generated/content-mapper-types.d.ts",
    "virtual-ts-checker-strict.d.ts",
    "virtual-ts-checker.d.ts",
    "virtual-ts-emit-overloads.d.ts",
    "virtual-ts-emits.d.ts",
    "virtual-ts-globals.d.ts",
    "virtual-ts-instance-props.d.ts",
    "virtual-ts-listeners.d.ts",
    "virtual-ts-patterns.d.ts",
    "virtual-ts-raw-props.d.ts",
    "virtual-ts-refs.d.ts",
    "virtual-ts-slots.d.ts",
    "virtual-ts-vue-globals.d.ts",
    "virtual-ts.d.mts",
    "virtual-ts.d.ts",
];

#[test]
fn standard_tsgo_keeps_helpers_inline_for_sources_outside_the_sdk_scope() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(std::path::PathBuf::from) else {
        eprintln!("skipping shared-helper scope check: {TSGO_ENV} is not set");
        return;
    };
    let cases_root = workspace_root().join("target/vize-tests/tests");
    std::fs::create_dir_all(&cases_root).unwrap();
    let project = tempfile::Builder::new()
        .prefix("content-mapper-shared-helper-scope-")
        .tempdir_in(&cases_root)
        .unwrap();
    let root = project.path();
    for (path, contents) in REPORTED {
        let path = root.join(path);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, contents).unwrap();
    }
    let tools = root.join("tools");
    install_mapper_manifest(&tools);
    install_helper_sdk(&tools);
    install_vue_package(&tools);
    std::fs::create_dir_all(root.join("app/node_modules")).unwrap();
    install_vue_package(&root.join("app"));

    let reported = check(&tsgo, &tools, "tsconfig.json");
    assert_success(&reported);
    assert_eq!(
        loaded_sdk_files(&tools, &reported),
        Vec::<&str>::new(),
        "sources outside the SDK scope must not import it: {}",
        output_text(&reported)
    );

    // The same components inside the tooling directory reach the SDK.
    for name in ["App.vue", "Child.vue"] {
        let local = tools.join("src").join(name);
        std::fs::create_dir_all(local.parent().unwrap()).unwrap();
        std::fs::copy(root.join("app/src").join(name), local).unwrap();
    }
    let mut config: serde_json::Value =
        serde_json::from_str(reported!("tools/tsconfig.json")).unwrap();
    config["include"] = serde_json::json!(["src", "../app/src"]);
    std::fs::write(
        tools.join("tsconfig.local.json"),
        serde_json::to_vec_pretty(&config).unwrap(),
    )
    .unwrap();
    let mixed = check(&tsgo, &tools, "tsconfig.local.json");
    assert_success(&mixed);
    assert_eq!(
        loaded_sdk_files(&tools, &mixed),
        SHARED_SDK_FILES,
        "sources inside the SDK scope must keep the shared helpers: {}",
        output_text(&mixed)
    );
}

/// A package below the tsconfig may install its own `vize`. TypeScript then
/// resolves that package's generated imports to the nearer install, which the
/// project never qualified, so its sources keep inline helpers.
#[test]
fn standard_tsgo_keeps_helpers_inline_below_a_nearer_sdk_install() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(std::path::PathBuf::from) else {
        eprintln!("skipping nearer SDK install check: {TSGO_ENV} is not set");
        return;
    };
    let cases_root = workspace_root().join("target/vize-tests/tests");
    std::fs::create_dir_all(&cases_root).unwrap();
    let project = tempfile::Builder::new()
        .prefix("content-mapper-nearer-sdk-install-")
        .tempdir_in(&cases_root)
        .unwrap();
    let root = project.path();
    let pinned = root.join("packages/pinned");
    for package in ["pinned", "plain"] {
        for (path, contents) in &REPORTED[3..] {
            let path = root.join("packages").join(package).join(&path[4..]);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, contents).unwrap();
        }
    }
    let mut config: serde_json::Value =
        serde_json::from_str(reported!("tools/tsconfig.json")).unwrap();
    config["include"] = serde_json::json!(["packages/*/src"]);
    std::fs::write(
        root.join("tsconfig.json"),
        serde_json::to_vec_pretty(&config).unwrap(),
    )
    .unwrap();
    for owner in [root, pinned.as_path()] {
        install_mapper_manifest(owner);
        install_helper_sdk(owner);
    }
    install_vue_package(root);

    let output = check(&tsgo, root, "tsconfig.json");
    assert_success(&output);
    assert_eq!(
        loaded_sdk_files(&pinned, &output),
        Vec::<&str>::new(),
        "sources below a nearer install must not import it: {}",
        output_text(&output)
    );
    assert_eq!(
        loaded_sdk_files(root, &output),
        SHARED_SDK_FILES,
        "sources that reach the qualified SDK must keep the shared helpers: {}",
        output_text(&output)
    );
}

/// Install every helper subpath and declaration exactly as published.
pub(super) fn install_helper_sdk(project: &Path) {
    let published = workspace_root().join("npm/cli");
    let package = project.join("node_modules/vize");
    let manifest_path = package.join("package.json");
    let mut manifest: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&manifest_path).unwrap()).unwrap();
    let published_manifest: serde_json::Value =
        serde_json::from_slice(&std::fs::read(published.join("package.json")).unwrap()).unwrap();
    manifest["exports"] = published_manifest["exports"].clone();
    std::fs::write(manifest_path, serde_json::to_vec_pretty(&manifest).unwrap()).unwrap();
    for directory in ["", "generated"] {
        for entry in std::fs::read_dir(published.join(directory)).unwrap() {
            let entry = entry.unwrap();
            let name = entry.file_name();
            let is_declaration = name.to_str().is_some_and(|name| {
                [".d.ts", ".d.mts", ".d.cts"]
                    .iter()
                    .any(|extension| name.ends_with(extension))
            });
            if is_declaration && entry.file_type().unwrap().is_file() {
                let target = package.join(directory).join(name);
                std::fs::create_dir_all(target.parent().unwrap()).unwrap();
                std::fs::copy(entry.path(), target).unwrap();
            }
        }
    }
}

fn check(tsgo: &Path, project: &Path, config: &str) -> Output {
    run_tsgo(
        tsgo,
        project,
        &[
            "--runExternalCode",
            "--noEmit",
            "--listFiles",
            "-p",
            config,
            "--pretty",
            "false",
        ],
    )
}

/// Program files TypeScript loaded from the installed `vize` SDK.
fn loaded_sdk_files<'a>(project: &Path, output: &'a Output) -> Vec<&'a str> {
    let sdk = std::fs::canonicalize(project.join("node_modules/vize")).unwrap();
    let mut files = std::str::from_utf8(&output.stdout)
        .unwrap()
        .lines()
        .filter_map(|line| Path::new(line).strip_prefix(&sdk).ok()?.to_str())
        .collect::<Vec<_>>();
    files.sort_unstable();
    files
}
