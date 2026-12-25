//! A component's checked props print in authored terms: the props a child
//! declares, then Vue's public attrs, as vue-tsc 3.3.14 prints them. No
//! generated alias (`ComponentPropsForTemplate`, `__Child_CheckProps_0`, the
//! generated `Props` of an inline props literal, `$SetupProps`) names them,
//! for props, emits, models, slots, generic children and authored interfaces,
//! through both the Content Mapper and `vize check`.

use std::{fs, path::Path, path::PathBuf, process::Command};

use super::{TSGO_ENV, check_project, install_mapper_manifest, install_vue_package, output_text};
use crate::check_canon_recent_issues_cli::{
    link_workspace_vue, resolve_test_corsa_path, unique_case_dir,
};
use crate::support::corsa_requirement;

macro_rules! fixture {
    ($path:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/authored-prop-types/",
            $path
        ))
    };
}

const SOURCES: [(&str, &str); 7] = [
    ("src/Child.vue", fixture!("Child.vue.txt")),
    ("src/EmitsChild.vue", fixture!("EmitsChild.vue.txt")),
    ("src/ModelChild.vue", fixture!("ModelChild.vue.txt")),
    ("src/SlotChild.vue", fixture!("SlotChild.vue.txt")),
    ("src/GenericChild.vue", fixture!("GenericChild.vue.txt")),
    ("src/InterfaceChild.vue", fixture!("InterfaceChild.vue.txt")),
    ("src/Parent.vue", fixture!("Parent.vue.txt")),
];

/// The open attribute tail (`checkUnknownProps` off) and the closed one.
fn tsconfig(strict_templates: bool) -> &'static str {
    if strict_templates {
        fixture!("tsconfig.strict.json.txt")
    } else {
        fixture!("tsconfig.json.txt")
    }
}

fn write_sources(project: &Path, tsconfig: &str) {
    fs::write(project.join("tsconfig.json"), tsconfig).unwrap();
    for (path, contents) in SOURCES {
        let path = project.join(path);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, contents).unwrap();
    }
}

/// The per-prop value errors every configuration reports. They name only the
/// value and the declared prop type.
const VALUE_ROWS: &str = concat!(
    "src/Parent.vue(11,11): error TS2322: Type 'string' is not assignable to type 'number'.\n",
    "src/Parent.vue(13,16): error TS2322: Type 'string' is not assignable to type 'number'.\n",
    "src/Parent.vue(15,16): error TS2322: Type 'string' is not assignable to type 'number'.\n",
    "src/Parent.vue(17,15): error TS2322: Type 'string' is not assignable to type 'number'.\n",
    "src/Parent.vue(19,28): error TS2322: Type 'string' is not assignable to type 'number'.\n",
);

// Stable 7.1.2 elides each anonymous intersection member as `...`.
// Only adjust the expected rows. The previous checker snapshots remain exact.
fn compact_members(runtime: &Path) -> bool {
    let version = Command::new(runtime).arg("--version").output().unwrap();
    assert!(version.status.success());
    std::str::from_utf8(&version.stdout).unwrap().trim() == "Version 7.1.2"
}

fn assert_mapper_rows(stdout: &[u8], expected: &str, compact: bool, members: usize) {
    let mut rows = [VALUE_ROWS, expected].concat();
    if compact {
        assert_eq!(rows.matches(" & { ...; }").count(), members);
        rows = rows.replace(" & { ...; }", " & ...");
    }
    assert_eq!(std::str::from_utf8(stdout).unwrap(), rows);
}

fn mapper_output(strict_templates: bool) -> Option<(Vec<u8>, bool)> {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact Content Mapper conformance: {TSGO_ENV} is not set");
        return None;
    };
    assert!(tsgo.is_file(), "{TSGO_ENV} is not a file");
    let cases_root = super::workspace_root().join("target/vize-tests/tests");
    fs::create_dir_all(&cases_root).unwrap();
    let project = tempfile::Builder::new()
        .prefix("authored-prop-types-")
        .tempdir_in(cases_root)
        .unwrap();
    install_mapper_manifest(project.path());
    install_vue_package(project.path());
    let tsconfig = tsconfig(strict_templates).replacen(
        "  \"include\"",
        "  \"contentMappers\": [{ \"package\": \"vize\", \"extensions\": [\".vue\"] }],\n  \"include\"",
        1,
    );
    write_sources(project.path(), &tsconfig);
    let output = check_project(&tsgo, project.path(), "tsconfig.json");
    assert_eq!(output.status.code(), Some(2), "{}", output_text(&output));
    assert_eq!(output.stderr, b"", "{}", output_text(&output));
    Some((output.stdout, compact_members(&tsgo)))
}

#[test]
fn content_mapper_prints_checked_props_in_authored_terms() {
    let Some((stdout, compact)) = mapper_output(false) else {
        return;
    };
    // vue-tsc 3.3.14 prints the same parameter types for `Child`,
    // `EmitsChild`, `SlotChild` and `InterfaceChild`. Its model and generic
    // rows differ only in what each tool declares: Vize keeps the model's
    // `modelModifiers` prop and the attribute surface of the generic child's
    // native root. `bogus` is an open attribute here.
    let expected = concat!(
        "src/Parent.vue(20,4): error TS2345: Argument of type '{ value: \"a\"; }' is not assignable to parameter of type '{ value: \"a\"; count: number; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & { abbr?: unknown; about?: unknown; \"accent-height\"?: unknown; ... 679 more ...; zoomAndPan?: unknown; } & { ...; } & Record<...>'.\n",
        "  Property 'count' is missing in type '{ value: \"a\"; }' but required in type '{ value: \"a\"; count: number; }'.\n",
        "src/Parent.vue(21,20): error TS2322: Type 'string' is not assignable to type 'number'.\n",
        "src/Parent.vue(12,4): error TS2345: Argument of type '{}' is not assignable to parameter of type '{ readonly count: number; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & Record<string, unknown>'.\n",
        "  Property 'count' is missing in type '{}' but required in type '{ readonly count: number; }'.\n",
        "src/Parent.vue(14,4): error TS2345: Argument of type '{}' is not assignable to parameter of type '{ readonly count: number; readonly onChange?: ((value: number) => any) | undefined; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & Record<...>'.\n",
        "  Property 'count' is missing in type '{}' but required in type '{ readonly count: number; readonly onChange?: ((value: number) => any) | undefined; }'.\n",
        "src/Parent.vue(16,4): error TS2345: Argument of type '{}' is not assignable to parameter of type '{ readonly modelValue: number; readonly modelModifiers?: Partial<Record<string, true>> | undefined; readonly \"onUpdate:modelValue\"?: ((value: number) => any) | undefined; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & Record<...>'.\n",
        "  Property '\"modelValue\"' is missing in type '{}' but required in type '{ readonly modelValue: number; readonly modelModifiers?: Partial<Record<string, true>> | undefined; readonly \"onUpdate:modelValue\"?: ((value: number) => any) | undefined; }'.\n",
        "src/Parent.vue(18,4): error TS2345: Argument of type '{}' is not assignable to parameter of type '{ readonly count: number; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & Record<string, unknown>'.\n",
        "  Property 'count' is missing in type '{}' but required in type '{ readonly count: number; }'.\n",
        "src/Parent.vue(22,4): error TS2345: Argument of type '{}' is not assignable to parameter of type '{ readonly count: number; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & Record<string, unknown>'.\n",
        "  Property 'count' is missing in type '{}' but required in type '{ readonly count: number; }'.\n",
    );
    assert_mapper_rows(&stdout, expected, compact, 1);
}

#[test]
fn content_mapper_prints_strict_checked_props_in_authored_terms() {
    let Some((stdout, compact)) = mapper_output(true) else {
        return;
    };
    // The closed tail adds the native attribute surface after Vue's public
    // attrs. Where the props are long, TypeScript elides the tail, never the
    // props, and the excess-property row names the same checked type. The
    // rows are the exact upstream checker's.
    let expected = concat!(
        "src/Parent.vue(20,4): error TS2345: Argument of type '{ value: \"a\"; }' is not assignable to parameter of type '{ value: \"a\"; count: number; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & { abbr?: unknown; about?: unknown; \"accent-height\"?: unknown; ... 679 more ...; zoomAndPan?: unknown; } & { ...; } & { ...; }'.\n",
        "  Property 'count' is missing in type '{ value: \"a\"; }' but required in type '{ value: \"a\"; count: number; }'.\n",
        "src/Parent.vue(21,20): error TS2322: Type 'string' is not assignable to type 'number'.\n",
        "src/Parent.vue(23,21): error TS2353: Object literal may only specify known properties, and '\"bogus\"' does not exist in type '{ readonly count: number; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & { abbr?: unknown; about?: unknown; \"accent-height\"?: unknown; ... 679 more ...; zoomAndPan?: unknown; } & { ...; }'.\n",
        "src/Parent.vue(12,4): error TS2345: Argument of type '{}' is not assignable to parameter of type '{ readonly count: number; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & { abbr?: unknown; about?: unknown; \"accent-height\"?: unknown; ... 679 more ...; zoomAndPan?: unknown; } & { ...; }'.\n",
        "  Property 'count' is missing in type '{}' but required in type '{ readonly count: number; }'.\n",
        "src/Parent.vue(14,4): error TS2345: Argument of type '{}' is not assignable to parameter of type '{ readonly count: number; readonly onChange?: ((value: number) => any) | undefined; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & { ...; } & { ...; }'.\n",
        "  Property 'count' is missing in type '{}' but required in type '{ readonly count: number; readonly onChange?: ((value: number) => any) | undefined; }'.\n",
        "src/Parent.vue(16,4): error TS2345: Argument of type '{}' is not assignable to parameter of type '{ readonly modelValue: number; readonly modelModifiers?: Partial<Record<string, true>> | undefined; readonly \"onUpdate:modelValue\"?: ((value: number) => any) | undefined; } & ... 4 more ... & { ...; }'.\n",
        "  Property '\"modelValue\"' is missing in type '{}' but required in type '{ readonly modelValue: number; readonly modelModifiers?: Partial<Record<string, true>> | undefined; readonly \"onUpdate:modelValue\"?: ((value: number) => any) | undefined; }'.\n",
        "src/Parent.vue(18,4): error TS2345: Argument of type '{}' is not assignable to parameter of type '{ readonly count: number; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & { abbr?: unknown; about?: unknown; \"accent-height\"?: unknown; ... 679 more ...; zoomAndPan?: unknown; } & { ...; }'.\n",
        "  Property 'count' is missing in type '{}' but required in type '{ readonly count: number; }'.\n",
        "src/Parent.vue(22,4): error TS2345: Argument of type '{}' is not assignable to parameter of type '{ readonly count: number; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & { abbr?: unknown; about?: unknown; \"accent-height\"?: unknown; ... 679 more ...; zoomAndPan?: unknown; } & { ...; }'.\n",
        "  Property 'count' is missing in type '{}' but required in type '{ readonly count: number; }'.\n",
    );
    assert_mapper_rows(&stdout, expected, compact, 9);
}

/// `vize check --format json` rows without their `(source: …)` context.
fn check_rows(corsa_path: &Path, strict_templates: bool) -> Vec<vize_shared_lib::String> {
    let project = unique_case_dir(if strict_templates {
        "authored-prop-types-strict"
    } else {
        "authored-prop-types"
    });
    let _ = fs::remove_dir_all(&project);
    fs::create_dir_all(&project).unwrap();
    link_workspace_vue(&project).unwrap();
    write_sources(&project, tsconfig(strict_templates));
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project)
        .env("CORSA_PATH", corsa_path)
        .args(["check", "--format", "json"])
        .output()
        .unwrap();
    let json: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap_or_else(|error| {
        panic!(
            "{error}\n{}",
            std::string::String::from_utf8_lossy(&output.stderr)
        )
    });
    let _ = fs::remove_dir_all(&project);
    json["files"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|file| file["diagnostics"].as_array().unwrap().iter())
        .map(|diagnostic| {
            let text = diagnostic.as_str().unwrap();
            text.split_once(" (source:")
                .map_or(text, |(row, _)| row)
                .into()
        })
        .collect()
}

/// Rows both attribute tails report: per-prop values and, named by
/// `vize check`, every missing required prop.
const CHECK_ROWS: [&str; 12] = [
    "error:11:11 [TS2322] Type 'string' is not assignable to type 'number'.",
    "error:12:4 [TS2345] Missing required prop `count`.",
    "error:13:16 [TS2322] Type 'string' is not assignable to type 'number'.",
    "error:14:4 [TS2345] Missing required prop `count`.",
    "error:15:16 [TS2322] Type 'string' is not assignable to type 'number'.",
    "error:16:4 [TS2345] Missing required prop `\"modelValue\"`.",
    "error:17:15 [TS2322] Type 'string' is not assignable to type 'number'.",
    "error:18:4 [TS2345] Missing required prop `count`.",
    "error:19:28 [TS2322] Type 'string' is not assignable to type 'number'.",
    "error:20:4 [TS2345] Missing required prop `count`.",
    "error:21:20 [TS2322] Type 'string' is not assignable to type 'number'.",
    "error:22:4 [TS2345] Missing required prop `count`.",
];

#[test]
fn check_names_missing_props_and_prints_checked_props_in_authored_terms() {
    let selected = std::env::var_os("CORSA_PATH")
        .map(PathBuf::from)
        .or_else(resolve_test_corsa_path);
    let Some(runtime) = corsa_requirement::required_or_skip(selected) else {
        return;
    };
    assert_eq!(check_rows(&runtime, false), CHECK_ROWS);
    let rows = check_rows(&runtime, true);
    let mut strict = CHECK_ROWS.to_vec();
    // The closed tail adds the excess-property row, which names the checked
    // props in the same authored terms.
    let excess = "error:23:21 [TS2353] Object literal may only specify known properties, and '\"bogus\"' does not exist in type '{ readonly count: number; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & { abbr?: unknown; about?: unknown; \"accent-height\"?: unknown; ... 679 more ...; zoomAndPan?: unknown; } & { ...; }'.";
    let compact = excess.replace(" & { ...; }", " & ...");
    strict.push(if compact_members(&runtime) {
        compact.as_str()
    } else {
        excess
    });
    assert_eq!(rows, strict);
    eprintln!("authored props checked 12 open and 13 strict rows");
}
