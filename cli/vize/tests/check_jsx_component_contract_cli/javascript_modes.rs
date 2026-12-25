//! TypeScript's options decide whether a `.jsx` file is checked, as they do in
//! a plain `tsc` run over the same project.

use super::{JsxCheckProject, corsa_requirement, resolve_test_corsa_path};
use serde_json::Value;
use vize_shared_lib::{String, cstr};

macro_rules! fixture {
    ($name:literal) => {
        include_str!(concat!(
            "../../../../tests/_fixtures/differential/typechecker/jsx-javascript-modes/src/",
            $name
        ))
    };
}

/// Compiler options, and the pragma that starts `Library.jsx`.
const MODES: &[(&str, &str, &str)] = &[
    ("check-js", r#""allowJs": true, "checkJs": true,"#, ""),
    ("implied-allow-js", r#""checkJs": true,"#, ""),
    ("allow-js", r#""allowJs": true,"#, ""),
    ("check-js-off", r#""allowJs": true, "checkJs": false,"#, ""),
    ("ts-check", r#""allowJs": true,"#, "// @ts-check\n"),
    (
        "ts-check-over-option",
        r#""allowJs": true, "checkJs": false,"#,
        "// @ts-check\n",
    ),
    (
        "ts-nocheck",
        r#""allowJs": true, "checkJs": true,"#,
        "// @ts-nocheck\n",
    ),
    ("default", "", ""),
    ("no-allow-js", r#""allowJs": false,"#, ""),
    (
        "no-allow-js-ts-check",
        r#""allowJs": false,"#,
        "// @ts-check\n",
    ),
];

fn checks_javascript(options: &str, pragma: &str) -> bool {
    pragma != "// @ts-nocheck\n"
        && options.contains(r#"Js": true"#)
        && (options.contains(r#""checkJs": true"#) || !pragma.is_empty())
}

fn configure(project: &JsxCheckProject, options: &str, pragma: &str) {
    project.write(
        "tsconfig.json",
        &cstr!(
            r#"{{ "compilerOptions": {{ {options} "strict": true, "target": "ES2022",
"module": "ESNext", "moduleResolution": "bundler", "types": [], "jsx": "preserve",
"jsxImportSource": "vue", "noEmit": true }}, "include": ["src/**/*"] }}"#
        ),
    );
    project.write(
        "src/Library.jsx",
        &cstr!("{pragma}{}", fixture!("Library.jsx.txt")),
    );
}

/// One `file error:line:column [TScode] first message line` per diagnostic.
fn checked(project: &JsxCheckProject) -> Vec<String> {
    let output = project.check();
    let report: Value = serde_json::from_str(&output.stdout)
        .unwrap_or_else(|error| panic!("{error}\n{}\n{}", output.stdout, output.stderr));
    let mut rows = Vec::new();
    for file in report["files"].as_array().unwrap() {
        for diagnostic in file["diagnostics"].as_array().unwrap() {
            let text = diagnostic.as_str().unwrap().lines().next().unwrap();
            rows.push(cstr!("{} {text}", file["file"].as_str().unwrap()));
        }
    }
    rows.sort();
    rows
}

/// The same rows from `tsc` reading the authored sources.
fn typescript(project: &JsxCheckProject) -> Vec<String> {
    let mut rows = Vec::new();
    for line in project.typescript().lines() {
        // Continuation lines of one message are indented.
        let Some((path, rest)) = line.split_once('(').filter(|_| !line.starts_with(' ')) else {
            continue;
        };
        let (position, rest) = rest.split_once("): error ").unwrap();
        let (code, message) = rest.split_once(": ").unwrap();
        let position = position.replace(',', ":");
        rows.push(cstr!("{path} error:{position} [{code}] {message}"));
    }
    rows.sort();
    rows
}

#[test]
fn every_mode_reports_what_typescript_reports() {
    let Some(corsa_path) = corsa_requirement::required_or_skip(resolve_test_corsa_path()) else {
        return;
    };
    let project = JsxCheckProject::new("modes", corsa_path, true);
    project.write("src/Types.tsx", fixture!("Types.tsx.txt"));
    project.write("src/script.ts", fixture!("script.ts.txt"));
    project.write("src/view.tsx", fixture!("view.tsx.txt"));

    for &(mode, options, pragma) in MODES {
        configure(&project, options, pragma);
        let expected = typescript(&project);
        assert_eq!(checked(&project), expected, "{mode}");

        // The oracle must have exercised the mode it names.
        let library = expected
            .iter()
            .filter(|row| row.starts_with("src/Library.jsx "))
            .count();
        assert_eq!(
            library > 0,
            checks_javascript(options, pragma),
            "{mode}: {expected:#?}"
        );
        let script = expected
            .iter()
            .filter(|row| row.starts_with("src/script.ts "))
            .count();
        assert_ne!(script, 0, "{mode}: {expected:#?}");
    }
}

#[test]
fn a_vue_file_reads_the_types_of_a_jsx_module_in_every_mode() {
    let Some(corsa_path) = corsa_requirement::required_or_skip(resolve_test_corsa_path()) else {
        return;
    };
    let project = JsxCheckProject::new("modes-vue", corsa_path, true);
    project.write("src/Types.tsx", fixture!("Types.tsx.txt"));
    project.write("src/Page.vue", fixture!("Page.vue.txt"));

    for &(mode, options, pragma) in MODES {
        configure(&project, options, pragma);
        let rows = checked(&project);
        let (page, library): (Vec<_>, Vec<_>) = rows
            .into_iter()
            .partition(|row| row.starts_with("src/Page.vue "));
        let from_typescript = typescript(&project)
            .into_iter()
            .filter(|row| row.starts_with("src/Library.jsx "))
            .collect::<Vec<_>>();
        assert_eq!(library, from_typescript, "{mode}");

        let codes = page
            .iter()
            .map(|row| {
                row.split_once(" error:")
                    .unwrap()
                    .1
                    .split_once(']')
                    .unwrap()
                    .0
            })
            .collect::<Vec<_>>();
        let expected: &[&str] = if options.contains(r#"Js": true"#) {
            &["3:7 [TS2322", "7:12 [TS2322"]
        } else {
            &["2:32 [TS7016"]
        };
        assert_eq!(codes, expected, "{mode}: {page:#?}");
    }
}

/// The lowered file has no JSX left, so Vize checks a native element's prop
/// itself. That check must turn on and off with TypeScript's.
#[test]
fn a_wrong_native_prop_is_reported_only_where_typescript_checks() {
    let Some(corsa_path) = corsa_requirement::required_or_skip(resolve_test_corsa_path()) else {
        return;
    };
    let project = JsxCheckProject::new("modes-native", corsa_path, true);
    project.write("src/Types.tsx", fixture!("Types.tsx.txt"));
    let source = "const size = { value: 3 };
export const right = <input maxlength={3} />;
export const wrong = <input maxlength={size} />;
";
    for &(mode, options, pragma) in MODES {
        configure(&project, options, pragma);
        project.write("src/Native.jsx", &cstr!("{pragma}{source}"));
        let native = |rows: Vec<String>| {
            rows.into_iter()
                .filter_map(|row| {
                    let row = row.strip_prefix("src/Native.jsx error:")?;
                    Some(String::from(row.split_once(']')?.0))
                })
                .collect::<Vec<_>>()
        };
        let line = if pragma.is_empty() { 3 } else { 4 };
        // TypeScript marks the attribute, Vize the value on the same line.
        let expected = |position: String| {
            Vec::from_iter(checks_javascript(options, pragma).then_some(position))
        };
        assert_eq!(
            native(typescript(&project)),
            expected(cstr!("{line}:29 [TS2322")),
            "{mode}"
        );
        assert_eq!(
            native(checked(&project)),
            expected(cstr!("{line}:40 [TS2345")),
            "{mode}"
        );
    }
}
