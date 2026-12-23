//! A JavaScript SFC imported without `allowJs`. The expected rows are what
//! `vue-tsc` reports for the same sources and options.

use super::{output_json, required_corsa_path, run_check, unique_case_dir, write};

macro_rules! fixture {
    ($name:literal) => {
        include_str!(concat!(
            "../../../../tests/_fixtures/differential/typechecker/javascript-sfc-imports/src/",
            $name
        ))
    };
}

const CHILD: &str = fixture!("Child.vue.txt");
const APP: &str = fixture!("App.vue.txt");
const MAIN: &str = fixture!("main.ts.txt");
const SHIM: &str = fixture!("shims.d.ts.txt");
const USES_SHIM: &str = fixture!("uses-shim.ts.txt");

const GONE: &str = "src/main.ts error:5:18 [TS2307] Cannot find module './Gone.vue' or its corresponding type declarations.";

fn check(name: &str, options: &str, files: &[(&str, &str)]) -> Option<Vec<std::string::String>> {
    let corsa_path = required_corsa_path()?;
    let project_root = unique_case_dir(name);
    let _ = std::fs::remove_dir_all(&project_root);
    write(
        &project_root,
        "tsconfig.json",
        &format!(
            r#"{{"compilerOptions":{{{options},"target":"ESNext","lib":["ESNext","DOM"],"types":[],"noEmit":true,"noUncheckedSideEffectImports":true,"paths":{{"@/*":["./src/*"]}}}},"include":["src"]}}"#
        ),
    );
    write(&project_root, "package.json", r#"{"type":"module"}"#);
    for (path, content) in files {
        write(&project_root, path, content);
    }
    let output = run_check(&project_root, &corsa_path, &[]);
    let json = output_json(&output);
    let root = project_root.to_string_lossy().replace('\\', "/");
    let mut rows = Vec::new();
    for file in json["files"].as_array().unwrap() {
        let path = file["file"].as_str().unwrap().replace('\\', "/");
        let path = path.strip_prefix(&format!("{root}/")).unwrap_or(&path);
        for diagnostic in file["diagnostics"].as_array().unwrap() {
            let message = diagnostic.as_str().unwrap().replace(&root, "<project>");
            rows.push(format!("{path} {message}"));
        }
    }
    rows.sort();
    assert_eq!(output.status.success(), rows.is_empty(), "{name}: {json}");
    let _ = std::fs::remove_dir_all(&project_root);
    Some(rows)
}

fn untyped(importer: &str, specifier: &str) -> std::string::String {
    format!(
        "{importer} [TS7016] Could not find a declaration file for module '{specifier}'. '<project>/src/Child.vue' implicitly has an 'any' type."
    )
}

#[test]
fn denied_javascript_vue_imports_follow_no_implicit_any() {
    let files = [
        ("src/App.vue", APP),
        ("src/Child.vue", CHILD),
        ("src/main.ts", MAIN),
    ];
    let reported = || {
        vec![
            untyped("src/App.vue error:2:19", "./Child.vue"),
            untyped("src/main.ts error:1:19", "./Child.vue"),
            untyped("src/main.ts error:2:19", "@/Child.vue"),
            untyped("src/main.ts error:4:15", "./Child.vue"),
            GONE.into(),
        ]
    };
    for (name, options, expected) in [
        ("strict", r#""strict":true"#, reported()),
        ("default", r#""allowJs":false"#, reported()),
        (
            "explicit-any",
            r#""strict":true,"noImplicitAny":false"#,
            vec![GONE.into()],
        ),
        ("loose", r#""strict":false"#, vec![GONE.into()]),
    ] {
        for (kind, module) in [
            (
                "bundler",
                r#""module":"esnext","moduleResolution":"bundler""#,
            ),
            ("nodenext", r#""module":"nodenext""#),
        ] {
            let case = format!("denied-vue-{name}-{kind}");
            let Some(rows) = check(&case, &format!("{options},{module}"), &files) else {
                return;
            };
            assert_eq!(rows, expected, "{case}");
        }
    }
}

/// The project's own `*.vue` declaration keeps owning the import while an
/// implicit `any` is an error; that is why the generated module stays hidden.
#[test]
fn a_vue_declaration_owns_denied_javascript_imports() {
    let files = [
        ("src/Child.vue", CHILD),
        ("src/main.ts", USES_SHIM),
        ("src/shims.d.ts", SHIM),
    ];
    for module in [
        r#""strict":true,"module":"esnext","moduleResolution":"bundler""#,
        r#""strict":true,"module":"nodenext""#,
    ] {
        let Some(rows) = check("denied-vue-shim", module, &files) else {
            return;
        };
        assert_eq!(rows, Vec::<std::string::String>::new(), "{module}");
    }
}
