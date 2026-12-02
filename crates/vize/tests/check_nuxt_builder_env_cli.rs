//! #14280: import-only generated declarations retain their configured effects.
#![expect(clippy::unwrap_used, reason = "fixture assertions panic")]
#![expect(clippy::disallowed_macros, reason = "fixtures use std formatting")]

use std::path::Path;
use std::process::Command;

use crate::support::{corsa_path, corsa_requirement};

fn write(root: &Path, name: &str, source: &str) {
    let path = root.join(name);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, source).unwrap();
}

fn prepare(root: &Path, case: &str) {
    write(root, "package.json", r#"{"private":true,"type":"module"}"#);
    write(root, "nuxt.config.ts", "export {};\n");
    write(
        root,
        "tsconfig.json",
        r#"{"files":[],"references":[{"path":".nuxt/tsconfig.app.json"},{"path":".nuxt/tsconfig.server.json"}]}"#,
    );
    for (name, includes) in [
        ("app", serde_json::json!(["./nuxt.d.ts", "../app/**/*.ts"])),
        ("server", serde_json::json!(["../server/**/*.ts"])),
    ] {
        let config = serde_json::json!({
            "compilerOptions": {
                "strict":true,"skipLibCheck":true,"noEmit":true,"types":[],
                "target":"ESNext","module":"ESNext","moduleResolution":"Bundler",
                "paths":{"vite/client":["../node_modules/.pnpm/vite@fixture/node_modules/vite/client.d.ts"]}
            },
            "include":includes
        });
        write(
            root,
            &format!(".nuxt/tsconfig.{name}.json"),
            &config.to_string(),
        );
    }
    write(
        root,
        ".nuxt/nuxt.d.ts",
        if case == "unreferenced" {
            "export {};\n"
        } else {
            "/// <reference path=\"types/builder-env.d.ts\" />\nexport {};\n"
        },
    );
    write(root, ".nuxt/imports.d.ts", "export {};\n");
    write(
        root,
        ".nuxt/types/builder-env.d.ts",
        "import \"vite/client\";\n",
    );
    // Presence beside an owned file does not make a declaration program-owned.
    write(
        root,
        ".nuxt/types/unowned.d.ts",
        "import \"vite/client\";\n",
    );
    write(
        root,
        "node_modules/.pnpm/vite@fixture/node_modules/vite/package.json",
        r#"{"name":"vite","version":"0.0.0"}"#,
    );
    write(
        root,
        "node_modules/.pnpm/vite@fixture/node_modules/vite/client.d.ts",
        "interface ImportMeta { glob<T>(pattern: string): Record<string, () => Promise<T>>; }\n",
    );
    write(
        root,
        "app/utils/registry.ts",
        match case {
            "argument" => "export const modules = import.meta.glob<{ default: unknown }>(42);\n",
            "member" => "export const missing = import.meta.definitelyMissing;\n",
            _ => {
                "export const modules = import.meta.glob<{ default: unknown }>(\"../components/*.vue\");\n"
            }
        },
    );
    if case == "other-program" {
        write(
            root,
            "server/check.ts",
            "export const modules = import.meta.glob(\"./*.ts\");\n",
        );
    }
}

#[test]
fn nuxt_builder_declaration_imports_keep_typed_glob_and_program_boundaries() {
    let workspace = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let Some(backend) = corsa_requirement::required_or_skip(corsa_path::resolve(&workspace)) else {
        return;
    };
    for (case, diagnostic) in [
        ("valid", None),
        ("argument", Some("[TS2345]")),
        ("member", Some("[TS2339]")),
        ("unreferenced", Some("[TS2339]")),
        ("other-program", Some("[TS2339]")),
    ] {
        let directory = tempfile::tempdir().unwrap();
        let cache_home = tempfile::tempdir().unwrap();
        let root = directory.path().canonicalize().unwrap();
        prepare(&root, case);
        let output = Command::new(env!("CARGO_BIN_EXE_vize"))
            .current_dir(&root)
            .env("CORSA_PATH", &backend)
            .env("XDG_CACHE_HOME", cache_home.path())
            .args(["check", "--format", "json"])
            .output()
            .unwrap();
        let report: serde_json::Value = serde_json::from_slice(&output.stdout)
            .unwrap_or_else(|error| panic!("{case}: {error}: {output:?}"));
        let errors = report["files"]
            .as_array()
            .unwrap()
            .iter()
            .flat_map(|file| file["diagnostics"].as_array().unwrap())
            .collect::<Vec<_>>();
        assert_eq!(
            output.status.code(),
            Some(i32::from(diagnostic.is_some())),
            "{case}: {output:?}"
        );
        assert_eq!(
            report["errorCount"],
            usize::from(diagnostic.is_some()),
            "{case}: {report}"
        );
        assert_eq!(
            errors.len(),
            usize::from(diagnostic.is_some()),
            "{case}: {report}"
        );
        if let Some(code) = diagnostic {
            assert_eq!(
                errors[0].as_str().unwrap().split_whitespace().nth(1),
                Some(code),
                "{case}: {report}"
            );
        }
        if case == "other-program" {
            let failures = report["files"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|file| !file["diagnostics"].as_array().unwrap().is_empty())
                .collect::<Vec<_>>();
            assert_eq!(
                failures[0]["file"].as_str().unwrap().replace('\\', "/"),
                "server/check.ts",
                "{report}"
            );
        }
    }
}
