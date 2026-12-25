//! A stub for a value that the framework declares in `declare global` keeps
//! the precedence of a global augmentation.
//!
//! Nuxt declares the client `$fetch` in a generated `declare global` block,
//! and Nitro declares its own `$fetch` the same way in a declaration the
//! program loads first. tsc keeps the first augmentation. A script global
//! would merge ahead of both and replace Nitro's type everywhere.

use super::super::{
    create_project_case_without_node_modules, relative_path, resolve_test_tsgo_binary,
};
use crate::batch::{BatchTypeChecker, BatchTypeCheckerOptions, TypeChecker};
use crate::virtual_ts::VirtualTsOptions;

macro_rules! fixture {
    ($name:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/global-augmentation-stub-precedence/",
            $name
        ))
    };
}

#[test]
fn global_augmentation_stub_yields_to_an_earlier_augmentation() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let root = create_project_case_without_node_modules(
        "global-augmentation-stub-precedence",
        &[
            ("tsconfig.json", fixture!("tsconfig.json.txt")),
            ("src/client.ts", fixture!("client.ts.txt")),
            ("src/use.ts", fixture!("use.ts.txt")),
            (
                "node_modules/server-kit/package.json",
                fixture!("server-kit-package.json.txt"),
            ),
            (
                "node_modules/server-kit/index.d.ts",
                fixture!("server-kit-index.d.ts.txt"),
            ),
        ],
    );
    let project_root = vize_carton::path::canonicalize_non_verbatim(&root);
    let stubs = fixture!("stubs.txt").replace(
        "__PROJECT_ROOT__",
        project_root.to_str().expect("utf-8 test path"),
    );
    let options = BatchTypeCheckerOptions {
        virtual_ts_options: VirtualTsOptions {
            auto_import_stubs: stubs.lines().map(Into::into).collect(),
            ..Default::default()
        },
        ..Default::default()
    };
    let mut checker = BatchTypeChecker::with_options(&root, options).unwrap();
    checker.set_global_augmentation_names(["$fetch".into(), "useGreeting".into()]);
    checker.scan_project().unwrap();
    let result = checker.check_project().unwrap();
    let diagnostics: Vec<_> = result
        .diagnostics
        .iter()
        .map(|diagnostic| {
            (
                relative_path(&root, &diagnostic.file),
                diagnostic.line + 1,
                diagnostic.column + 1,
                diagnostic.code,
                diagnostic.message.clone(),
            )
        })
        .collect();
    std::fs::remove_dir_all(&root).unwrap();

    // Only the probe fails, and it names the server type: the generic call
    // accepts every method and `side` is the server's.
    assert_eq!(
        diagnostics,
        [(
            "src/use.ts".into(),
            9,
            14,
            Some(2322),
            "Type 'ServerFetch' is not assignable to type 'number'.".into(),
        )]
    );
}
