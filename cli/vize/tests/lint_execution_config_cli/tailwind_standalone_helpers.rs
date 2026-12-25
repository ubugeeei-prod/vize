//! The actual CLI loads both the original SFC and its extracted class helper.
use super::{lint, report};
use serde_json::{Value, json};
use std::{fs, path::Path};

fn check(root: &Path, name: &str, args: &[&str], expected: &Value) -> Value {
    let output = lint(root, args);
    let directory = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../target/differential/tailwind-standalone-helpers-14800");
    fs::create_dir_all(&directory).unwrap();
    fs::write(directory.join(format!("{name}.stdout")), &output.stdout).unwrap();
    fs::write(directory.join(format!("{name}.stderr")), &output.stderr).unwrap();
    assert_eq!(
        output.status.code(),
        Some(i32::from(
            expected
                .as_array()
                .unwrap()
                .iter()
                .any(|row| row["errorCount"].as_u64().unwrap() > 0)
        ))
    );
    let packet = report(&output);
    assert_eq!(&packet, expected);
    packet
}

#[test]
fn configured_tailwind_helpers_original_controls_and_repairs_have_complete_packets() {
    let root = tempfile::tempdir().unwrap();
    let fixture = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/_fixtures/differential/linter/tailwind-standalone-helpers-14800");
    for name in [
        "App.vue",
        "badge.ts",
        "app.css",
        "vite.config.ts",
        "package.json",
    ] {
        fs::copy(fixture.join(format!("{name}.txt")), root.path().join(name)).unwrap();
    }
    // Deterministic worker integration provider: loading the package's JS as
    // CSS, or losing its CommonJS default namespace, makes this test fail.
    let package = root.path().join("node_modules/tailwindcss");
    fs::create_dir_all(&package).unwrap();
    fs::write(package.join("package.json"), r#"{"name":"tailwindcss","version":"4.3.5","exports":{".":{"style":"./index.css","default":"./index.cjs"},"./package.json":"./package.json"}}"#).unwrap();
    fs::write(
        package.join("index.css"),
        "@theme { --spacing: 0.25rem; }\n",
    )
    .unwrap();
    fs::write(package.join("index.cjs"), r#"
async function load(css, options) {
  const sheet = await options.loadStylesheet('tailwindcss', options.base);
  if (!sheet.path.endsWith('.css') || !sheet.content.startsWith('@theme')) throw new Error('JavaScript was loaded as CSS');
  return { getClassOrder: classes => classes.map(name => [name, 1n]),
    candidatesToAst: classes => classes.map(name => [{kind:'rule',selector:'.'+name,nodes:[{kind:'declaration',property:'padding'}]}]) };
}
module.exports = Object.assign(function tailwind() {}, { __unstable__loadDesignSystem: load });
"#).unwrap();
    let expected: Value =
        serde_json::from_slice(&fs::read(fixture.join("expected-original.json")).unwrap()).unwrap();
    let args = ["App.vue", "badge.ts"];
    let original = check(root.path(), "original", &args, &expected);
    check(root.path(), "repeat", &args, &original);
    check(
        root.path(),
        "fix",
        &["--fix", "App.vue", "badge.ts"],
        &original,
    );
    for name in ["App.vue", "badge.ts"] {
        assert_eq!(
            fs::read(root.path().join(name)).unwrap(),
            fs::read(fixture.join(format!("{name}.txt"))).unwrap()
        );
    }
    let empty = json!([
        {"file":"App.vue","messages":[],"errorCount":0,"warningCount":0},
        {"file":"badge.ts","messages":[],"errorCount":0,"warningCount":0},
    ]);
    fs::write(
        root.path().join("App.vue"),
        "<template><div class=\"p-4\" /></template>\n",
    )
    .unwrap();
    fs::write(
        root.path().join("badge.ts"),
        "export const badge = cn('p-4')\n",
    )
    .unwrap();
    check(root.path(), "repaired", &args, &empty);
    // The configured name, independent argument values, and conditional
    // branches have exactly the same boundaries as template helper calls.
    fs::write(
        root.path().join("badge.ts"),
        "other('p-2 p-4'); cn('p-2', active ? 'p-4' : 'p-2');\n",
    )
    .unwrap();
    check(root.path(), "unconfigured-and-independent", &args, &empty);
    for name in ["App.vue", "badge.ts"] {
        fs::copy(fixture.join(format!("{name}.txt")), root.path().join(name)).unwrap();
    }
    let config = fs::read_to_string(root.path().join("vite.config.ts")).unwrap();
    fs::write(
        root.path().join("vite.config.ts"),
        config.replace("\"error\"", "\"off\""),
    )
    .unwrap();
    check(root.path(), "disabled", &args, &empty);
    fs::write(root.path().join("vite.config.ts"), config).unwrap();
    assert_eq!(
        check(root.path(), "final-original", &args, &expected),
        original
    );
}
