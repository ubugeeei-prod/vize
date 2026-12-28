//! A reference DAG should check ESM and CommonJS source modules only once,
//! while keeping their declarations resolvable under both import spellings.

use std::path::Path;

use serde_json::Value;
use vize_shared_lib::{String, cstr};

use super::{DiagnosticVector, create_solution, resolve_test_corsa_path, run_with_report, write};
use crate::support::corsa_requirement;

const MODULES: [&str; 4] = ["esm.mts", "common.cts", "esm-js.mjs", "common-js.cjs"];

fn owner_module_files(report: &Value, project: &str) -> Vec<String> {
    let program = report["programs"]
        .as_array()
        .unwrap()
        .iter()
        .find(|program| {
            program["root"]
                .as_str()
                .is_some_and(|root| root.replace('\\', "/") == project)
        })
        .unwrap();
    let mut modules = program["files"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|file| {
            let path = file.as_str().unwrap().replace('\\', "/");
            let stem = path.strip_prefix("packages/kit/src/")?;
            MODULES.contains(&stem).then_some(String::from(stem))
        })
        .collect::<Vec<_>>();
    modules.sort();
    modules
}

#[test]
fn referenced_module_extensions_share_declarations_without_rechecking_sources() {
    let Some(corsa) = corsa_requirement::required_or_skip(resolve_test_corsa_path()) else {
        return;
    };
    let root = create_solution("check-shared-module-extensions");
    write(
        &root,
        "tsconfig.base.json",
        r#"{"compilerOptions":{"strict":true,"target":"ES2022","module":"ESNext","moduleResolution":"bundler","composite":true,"emitDeclarationOnly":true,"allowImportingTsExtensions":true,"allowJs":true,"checkJs":true,"skipLibCheck":true}}"#,
    );
    write(
        &root,
        "tsconfig.json",
        r#"{"files":[],"references":[{"path":"./packages/kit"},{"path":"./packages/app"},{"path":"./packages/web"}]}"#,
    );
    write(
        &root,
        "packages/web/tsconfig.json",
        r#"{"extends":"../../tsconfig.base.json","compilerOptions":{"rootDir":"src","outDir":".out"},"include":["src/**/*"],"references":[{"path":"../kit"},{"path":"../app"}]}"#,
    );
    for module in ["esm.mts", "common.cts"] {
        write(
            &root,
            cstr!("packages/kit/src/{module}").as_str(),
            "export const value: number = 'owner-error';\n",
        );
    }
    write(
        &root,
        "packages/kit/src/esm-js.mjs",
        "/** @type {number} */\nexport const value = 'owner-error';\n",
    );
    write(
        &root,
        "packages/kit/src/common-js.cjs",
        "/** @type {number} */\nconst value = 'owner-error';\nmodule.exports = { value };\n",
    );
    // Runtime extension spellings in app, the typed extensions in web.
    // In both consumers, a wrong assignment must be diagnosed despite the
    // sources no longer being in their native programs.
    for (package, esm, common) in [
        ("app", "esm.mjs", "common.cjs"),
        ("web", "esm.mts", "common.cts"),
    ] {
        let source = cstr!(
            "import {{ value as esm }} from '../../kit/src/{esm}';\n\
             import {{ value as common }} from '../../kit/src/{common}';\n\
             import {{ value as jsEsm }} from '../../kit/src/esm-js.mjs';\n\
             import {{ value as jsCommon }} from '../../kit/src/common-js.cjs';\n\
             export const wrongEsm: string = esm;\n\
             export const wrongCommon: string = common;\n\
             export const wrongJsEsm: string = jsEsm;\n\
             export const wrongJsCommon: string = jsCommon;\n\
             export const valid: number[] = [esm, common, jsEsm, jsCommon];\n"
        );
        write(
            &root,
            cstr!("packages/{package}/src/modules.ts").as_str(),
            source.as_str(),
        );
    }
    let (shared, emits, shared_report) = run_with_report(&root, &corsa, true, 1);
    let (sources, _, sources_report) = run_with_report(&root, &corsa, false, 1);
    assert_eq!(shared, sources);
    let mut expected = vec![
        ("app/src/App.vue".to_owned(), 5, "TS2322".to_owned()),
        ("kit/src/KitPanel.vue".to_owned(), 4, "TS2322".to_owned()),
        ("kit/src/common-js.cjs".to_owned(), 2, "TS2322".to_owned()),
        ("kit/src/common.cts".to_owned(), 1, "TS2322".to_owned()),
        ("kit/src/esm-js.mjs".to_owned(), 2, "TS2322".to_owned()),
        ("kit/src/esm.mts".to_owned(), 1, "TS2322".to_owned()),
    ];
    for package in ["app", "web"] {
        expected.extend((5..=8).map(|line| {
            (
                cstr!("{package}/src/modules.ts").as_str().to_owned(),
                line,
                "TS2322".to_owned(),
            )
        }));
    }
    expected.sort();
    assert_eq!(shared, expected);
    assert_eq!(shared_report["files"], sources_report["files"]);
    assert_eq!(emits, 1);
    let expected_owner = ["common-js.cjs", "common.cts", "esm-js.mjs", "esm.mts"];
    assert_eq!(
        owner_module_files(&shared_report, "packages/kit"),
        expected_owner
    );
    for importer in ["packages/app", "packages/web"] {
        assert_eq!(
            owner_module_files(&sources_report, importer),
            expected_owner
        );
        assert_eq!(
            owner_module_files(&shared_report, importer),
            Vec::<String>::new()
        );
    }
    assert_forbidden_extensions(&root, &corsa, expected);
    assert_repaired_solution(&root, &corsa);
    let _ = std::fs::remove_dir_all(&root);
}

fn assert_forbidden_extensions(root: &Path, corsa: &str, mut expected: DiagnosticVector) {
    // Keep an authored compiler-option diagnostic if the explicit typed
    // extensions are forbidden. The last four type errors still reach the
    // consumer unchanged, and generated declarations do not legalize imports.
    let config_path = root.join("tsconfig.base.json");
    let config = std::fs::read_to_string(&config_path).unwrap();
    std::fs::write(
        &config_path,
        config.replace(
            "\"allowImportingTsExtensions\":true",
            "\"allowImportingTsExtensions\":false",
        ),
    )
    .unwrap();
    let (forbidden, _, forbidden_report) = run_with_report(root, corsa, true, 1);
    let (forbidden_sources, _, forbidden_sources_report) = run_with_report(root, corsa, false, 1);
    assert_eq!(forbidden_report["files"], forbidden_sources_report["files"]);
    expected.extend([
        ("web/src/modules.ts".to_owned(), 1, "TS5097".to_owned()),
        ("web/src/modules.ts".to_owned(), 2, "TS5097".to_owned()),
    ]);
    expected.sort();
    assert_eq!(forbidden, expected);
    assert_eq!(forbidden, forbidden_sources);
    std::fs::write(&config_path, config).unwrap();
}

fn assert_repaired_solution(root: &Path, corsa: &str) {
    // Repair the unchanged path identities in-place; both native program
    // modes must see the new source/declaration content, not the broken run.
    for module in MODULES {
        let module_path = root.join("packages/kit/src").join(module);
        let source = std::fs::read_to_string(&module_path).unwrap();
        std::fs::write(module_path, source.replace("'owner-error'", "1")).unwrap();
    }
    for package in ["app", "web"] {
        let path = root.join("packages").join(package).join("src/modules.ts");
        let source = std::fs::read_to_string(&path).unwrap();
        std::fs::write(path, source.replace(": string =", ": number =")).unwrap();
    }
    for (relative, broken) in [
        ("packages/app/src/App.vue", "'app-wrong'"),
        ("packages/kit/src/KitPanel.vue", "'kit-wrong'"),
    ] {
        let path = root.join(relative);
        let source = std::fs::read_to_string(&path).unwrap();
        std::fs::write(path, source.replace(broken, "1")).unwrap();
    }
    let (clean, clean_emits, clean_report) = run_with_report(root, corsa, true, 0);
    let (clean_sources, _, clean_sources_report) = run_with_report(root, corsa, false, 0);
    assert_eq!(clean, Vec::new());
    assert_eq!(clean, clean_sources);
    assert_eq!(clean_report["files"], clean_sources_report["files"]);
    assert_eq!(clean_emits, 1);
}

#[test]
fn node_next_project_references_preserve_export_assignment_and_require() {
    let Some(corsa) = corsa_requirement::required_or_skip(resolve_test_corsa_path()) else {
        return;
    };
    let root = create_solution("check-shared-node-next");
    write(
        &root,
        "tsconfig.base.json",
        r#"{"compilerOptions":{"strict":true,"target":"ES2022","module":"NodeNext","moduleResolution":"NodeNext","composite":true,"emitDeclarationOnly":true,"skipLibCheck":true}}"#,
    );
    write(
        &root,
        "packages/kit/src/esm.mts",
        "export const value: number = 'owner-error';\n",
    );
    write(
        &root,
        "packages/kit/src/common.cts",
        "const value: number = 'owner-error';\nexport = { value };\n",
    );
    write(
        &root,
        "packages/kit/src/KitPanel.vue",
        "<template><p>valid</p></template>\n",
    );
    write(
        &root,
        "packages/app/src/App.vue",
        "<template><p>valid</p></template>\n",
    );
    write(
        &root,
        "packages/app/src/consume.mts",
        "import { value } from '../../kit/src/esm.mjs';\nexport const wrong: string = value;\nexport const valid: number = value;\n",
    );
    write(
        &root,
        "packages/app/src/consume.cts",
        "import common = require('../../kit/src/common.cjs');\nexport const wrong: string = common.value;\nexport const valid: number = common.value;\n",
    );
    let (shared, emits, shared_report) = run_with_report(&root, &corsa, true, 1);
    let (sources, _, sources_report) = run_with_report(&root, &corsa, false, 1);
    assert_eq!(
        shared,
        vec![
            ("app/src/consume.cts".to_owned(), 2, "TS2322".to_owned()),
            ("app/src/consume.mts".to_owned(), 2, "TS2322".to_owned()),
            ("kit/src/common.cts".to_owned(), 1, "TS2322".to_owned()),
            ("kit/src/esm.mts".to_owned(), 1, "TS2322".to_owned()),
        ]
    );
    assert_eq!(shared, sources);
    assert_eq!(shared_report["files"], sources_report["files"]);
    assert_eq!(emits, 1);
    assert_eq!(
        owner_module_files(&shared_report, "packages/kit"),
        ["common.cts", "esm.mts"]
    );
    assert_eq!(
        owner_module_files(&sources_report, "packages/app"),
        ["common.cts", "esm.mts"]
    );
    assert_eq!(
        owner_module_files(&shared_report, "packages/app"),
        Vec::<String>::new()
    );
    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn an_unbuilt_commonjs_package_keeps_its_export_assignment() {
    let Some(corsa) = corsa_requirement::required_or_skip(resolve_test_corsa_path()) else {
        return;
    };
    let root = create_solution("check-shared-unbuilt-commonjs");
    write(
        &root,
        "tsconfig.base.json",
        r#"{"compilerOptions":{"strict":true,"target":"ES2022","module":"NodeNext","moduleResolution":"NodeNext","composite":true,"emitDeclarationOnly":true,"skipLibCheck":true}}"#,
    );
    write(
        &root,
        "packages/kit/package.json",
        r#"{"name":"kit","version":"1.0.0","exports":{".":{"require":"./dist/index.cjs"}}}"#,
    );
    write(
        &root,
        "packages/kit/src/index.cts",
        "const value: number = 1; export = { value };\n",
    );
    for path in ["packages/kit/src/KitPanel.vue", "packages/app/src/App.vue"] {
        write(&root, path, "<template><p>valid</p></template>\n");
    }
    write(
        &root,
        "packages/app/src/consume.cts",
        "import common = require('kit');\nexport const valid: number = common.value;\nexport const wrong: string = common.value;\n",
    );
    let modules = root.join("packages/app/node_modules");
    std::fs::create_dir_all(&modules).unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(root.join("packages/kit"), modules.join("kit")).unwrap();
    #[cfg(windows)]
    std::os::windows::fs::symlink_dir(root.join("packages/kit"), modules.join("kit")).unwrap();
    let (shared, emits, shared_report) = run_with_report(&root, &corsa, true, 1);
    let (sources, _, sources_report) = run_with_report(&root, &corsa, false, 1);
    assert_eq!(
        shared,
        vec![("app/src/consume.cts".to_owned(), 3, "TS2322".to_owned())]
    );
    assert_eq!(emits, 1);
    assert_eq!(shared, sources);
    assert_eq!(shared_report["files"], sources_report["files"]);
    let _ = std::fs::remove_dir_all(&root);
}
