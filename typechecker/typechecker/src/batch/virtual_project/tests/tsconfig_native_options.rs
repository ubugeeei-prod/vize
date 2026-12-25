#![expect(clippy::disallowed_macros, reason = "fixtures use std strings")]
use std::fs;

use super::{SHARED_HELPERS_FILE, VirtualProject, unique_case_dir};

mod jsconfig;

#[test]
fn import_emit_modes_follow_the_nearest_installed_typescript() {
    let root = unique_case_dir("tsconfig-import-emit-modes");
    let package = root.join("node_modules/typescript");
    fs::create_dir_all(&package).unwrap();
    let selected = root.join("tsconfig.json");
    for (version, mode, retained) in [
        ("4.9.5", "preserve", false),
        ("4.0.2", "remove", false),
        ("4.9.5", "error", true),
        ("4.9.5", "unknown", true),
        ("5.8.3", "preserve", true),
        ("7.0.2", "preserve", true),
        ("invalid", "preserve", true),
    ] {
        fs::write(
            package.join("package.json"),
            serde_json::json!({"version": version}).to_string(),
        )
        .unwrap();
        let options = serde_json::json!({"importsNotUsedAsValues": mode, "noSuchOption": true, "baseUrl": "."});
        let source = serde_json::json!({"compilerOptions": options}).to_string();
        fs::write(&selected, &source).unwrap();
        let mut project = VirtualProject::new(&root).unwrap();
        project.set_tsconfig_path(Some(selected.clone()));
        project.materialize().unwrap();
        let (probe, _) = project.write_option_probe_tsconfig().unwrap().unwrap();
        for config in [project.generated_tsconfig_path(), probe] {
            let value: serde_json::Value =
                serde_json::from_slice(&fs::read(config).unwrap()).unwrap();
            let actual = &value["compilerOptions"];
            assert_eq!(
                actual.get("importsNotUsedAsValues").is_some(),
                retained,
                "{version} {mode}"
            );
            assert_eq!(actual["noSuchOption"], true);
        }
        assert_eq!(fs::read_to_string(&selected).unwrap(), source);
    }
    let _ = fs::remove_dir_all(root);
}

#[test]
fn materialized_tsconfig_normalizes_native_removed_options() {
    let case_dir = unique_case_dir("tsconfig-native-removed-options");
    let _ = fs::remove_dir_all(&case_dir);
    let src_dir = case_dir.join("src");
    fs::create_dir_all(&src_dir).unwrap();
    fs::write(
        case_dir.join("tsconfig.json"),
        r#"{
  "compilerOptions": {
    "target": "ES5",
    "module": "ESNext",
    "moduleResolution": "node",
    "downlevelIteration": true
  }
}"#,
    )
    .unwrap();
    let vue_path = src_dir.join("App.vue");
    fs::write(
        &vue_path,
        "<script setup lang=\"ts\">const count = 1</script>",
    )
    .unwrap();

    let mut project = VirtualProject::new(&case_dir).unwrap();
    project.register_path(&vue_path).unwrap();
    project.materialize().unwrap();

    let tsconfig_path = project.virtual_root().join("tsconfig.json");
    let value: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(tsconfig_path).unwrap()).unwrap();
    let compiler_options = value["compilerOptions"].as_object().unwrap();

    assert_eq!(compiler_options["target"], serde_json::json!("ES2015"));
    assert_eq!(
        compiler_options["moduleResolution"],
        serde_json::json!("bundler")
    );
    assert_eq!(
        compiler_options["resolvePackageJsonExports"],
        serde_json::json!(false)
    );
    assert_eq!(
        compiler_options["resolvePackageJsonImports"],
        serde_json::json!(false)
    );
    assert!(!compiler_options.contains_key("downlevelIteration"));

    let _ = fs::remove_dir_all(&case_dir);
}

/// #4964: the native checker follows TypeScript 6 in defaulting
/// `noUncheckedSideEffectImports` on, while the stable `tsc` a project runs
/// leaves it off — so `import "./x.css"` reported `TS2882` only under vize.
/// The mirror pins the stable default; a project that declares the option
/// keeps its setting.
#[test]
fn materialized_tsconfig_pins_stable_side_effect_import_checking() {
    for (name, declared, expected) in [
        ("tsconfig-side-effect-default", None, false),
        ("tsconfig-side-effect-opt-in", Some(true), true),
        ("tsconfig-side-effect-explicit-off", Some(false), false),
    ] {
        let case_dir = unique_case_dir(name);
        let _ = fs::remove_dir_all(&case_dir);
        let src_dir = case_dir.join("src");
        fs::create_dir_all(&src_dir).unwrap();
        let declared_line = declared
            .map(|value| format!("\n    \"noUncheckedSideEffectImports\": {value},"))
            .unwrap_or_default();
        fs::write(
            case_dir.join("tsconfig.json"),
            format!(
                r#"{{
  "compilerOptions": {{
    "strict": true,{declared_line}
    "module": "ESNext",
    "moduleResolution": "bundler"
  }}
}}"#
            ),
        )
        .unwrap();
        let vue_path = src_dir.join("App.vue");
        fs::write(
            &vue_path,
            "<script setup lang=\"ts\">const count = 1</script>",
        )
        .unwrap();

        let mut project = VirtualProject::new(&case_dir).unwrap();
        project.register_path(&vue_path).unwrap();
        project.materialize().unwrap();

        let tsconfig_path = project.virtual_root().join("tsconfig.json");
        let value: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(tsconfig_path).unwrap()).unwrap();
        let compiler_options = value["compilerOptions"].as_object().unwrap();

        assert_eq!(
            compiler_options["noUncheckedSideEffectImports"],
            serde_json::json!(expected),
            "{name}: {value:#}"
        );

        let _ = fs::remove_dir_all(&case_dir);
    }
}

#[test]
fn materialized_tsconfig_preserves_ts_extension_import_policy() {
    for (name, declared) in [
        ("tsconfig-ts-extension-default", None),
        ("tsconfig-ts-extension-opt-in", Some(true)),
        ("tsconfig-ts-extension-explicit-off", Some(false)),
    ] {
        let case_dir = unique_case_dir(name);
        let _ = fs::remove_dir_all(&case_dir);
        let src_dir = case_dir.join("src");
        fs::create_dir_all(&src_dir).unwrap();
        let declared_line = declared
            .map(|value| format!("\n    \"allowImportingTsExtensions\": {value},"))
            .unwrap_or_default();
        fs::write(
            case_dir.join("tsconfig.json"),
            format!(
                r#"{{
  "compilerOptions": {{{declared_line}
    "module": "ESNext",
    "moduleResolution": "bundler",
    "noEmit": true
  }}
}}"#
            ),
        )
        .unwrap();
        let vue_path = src_dir.join("App.vue");
        fs::write(
            &vue_path,
            "<script setup lang=\"ts\">const count = 1</script>",
        )
        .unwrap();

        let mut project = VirtualProject::new(&case_dir).unwrap();
        project.register_path(&vue_path).unwrap();
        project.materialize().unwrap();

        let tsconfig_path = project.virtual_root().join("tsconfig.json");
        let value: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(tsconfig_path).unwrap()).unwrap();
        let actual = value["compilerOptions"].get("allowImportingTsExtensions");
        assert_eq!(
            actual.and_then(serde_json::Value::as_bool),
            declared,
            "{name}: {value:#}"
        );

        let declaration_config = project
            .write_declaration_tsconfig(&case_dir.join("dist"), false, false)
            .unwrap();
        let value: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(declaration_config).unwrap()).unwrap();
        assert_eq!(
            value["compilerOptions"]["allowImportingTsExtensions"],
            serde_json::Value::Bool(true),
            "{name}: declaration inputs must accept Canon's generated TypeScript extensions"
        );

        let _ = fs::remove_dir_all(&case_dir);
    }
}

#[test]
fn materialized_check_tsconfig_drops_composite_membership_checks() {
    let case_dir = unique_case_dir("tsconfig-drop-composite");
    let _ = fs::remove_dir_all(&case_dir);
    let src_dir = case_dir.join("src");
    fs::create_dir_all(&src_dir).unwrap();
    fs::write(
        case_dir.join("tsconfig.json"),
        r#"{
  "compilerOptions": {
    "composite": true,
    "strict": true,
    "module": "ESNext",
    "moduleResolution": "bundler"
  },
  "include": ["src/**/*.vue"]
}"#,
    )
    .unwrap();
    let vue_path = src_dir.join("App.vue");
    fs::write(
        &vue_path,
        "<script setup lang=\"ts\">import { label } from './util'; label</script>\n",
    )
    .unwrap();
    fs::write(src_dir.join("util.ts"), "export const label = 'ready'\n").unwrap();

    let mut project = VirtualProject::new(&case_dir).unwrap();
    project.set_tsconfig_path(Some(case_dir.join("tsconfig.json")));
    project.register_path(&vue_path).unwrap();
    project.materialize().unwrap();

    let tsconfig_path = project.virtual_root().join("tsconfig.json");
    let value: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(tsconfig_path).unwrap()).unwrap();
    let compiler_options = value["compilerOptions"].as_object().unwrap();

    assert!(
        !compiler_options.contains_key("composite"),
        "check mirrors must not inherit project-build membership diagnostics: {value:#}"
    );

    let _ = fs::remove_dir_all(&case_dir);
}

#[test]
fn materialized_tsconfig_adds_vue_jsx_defaults_for_lowered_tsx() {
    let case_dir = unique_case_dir("tsconfig-lowered-tsx-jsx");
    let _ = fs::remove_dir_all(&case_dir);
    let src_dir = case_dir.join("src");
    fs::create_dir_all(&src_dir).unwrap();
    fs::write(
        case_dir.join("tsconfig.json"),
        r#"{
  "compilerOptions": {
    "strict": true,
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "noEmit": true
  },
  "include": ["src/**/*"]
}"#,
    )
    .unwrap();
    let tsx_path = src_dir.join("Comp.tsx");
    fs::write(
        &tsx_path,
        "export const Comp = () => <button class=\"primary\">Save</button>;\n",
    )
    .unwrap();

    let mut project = VirtualProject::new(&case_dir).unwrap();
    project.set_tsconfig_path(Some(case_dir.join("tsconfig.json")));
    project.set_jsx_typecheck(true);
    project.register_path(&tsx_path).unwrap();
    project.materialize().unwrap();

    let tsconfig_path = project.virtual_root().join("tsconfig.json");
    let value: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(tsconfig_path).unwrap()).unwrap();
    let compiler_options = value["compilerOptions"].as_object().unwrap();

    assert_eq!(
        compiler_options["jsx"],
        serde_json::json!("preserve"),
        "{value:#}"
    );
    assert!(
        !compiler_options.contains_key("jsxImportSource"),
        "{value:#}"
    );
    let helpers = fs::read_to_string(project.virtual_root().join(SHARED_HELPERS_FILE)).unwrap();
    assert!(
        helpers.contains("/// <reference types=\"vue/jsx\" />"),
        "{helpers}"
    );

    let _ = fs::remove_dir_all(&case_dir);
}

#[test]
fn declaration_tsconfig_turns_off_options_that_only_add_diagnostics() {
    let case_dir = unique_case_dir("tsconfig-declaration-diagnostic-only-options");
    let _ = fs::remove_dir_all(&case_dir);
    let src_dir = case_dir.join("src");
    fs::create_dir_all(&src_dir).unwrap();
    fs::write(
        case_dir.join("tsconfig.json"),
        r#"{
  "compilerOptions": {
    "strict": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "noImplicitReturns": true,
    "noFallthroughCasesInSwitch": true,
    "noPropertyAccessFromIndexSignature": true,
    "noImplicitOverride": true,
    "allowUnreachableCode": false,
    "allowUnusedLabels": false,
    "exactOptionalPropertyTypes": true,
    "module": "ESNext",
    "moduleResolution": "bundler"
  }
}"#,
    )
    .unwrap();
    let vue_path = src_dir.join("App.vue");
    fs::write(&vue_path, "<template><slot /></template>").unwrap();

    let mut project = VirtualProject::new(&case_dir).unwrap();
    project.register_path(&vue_path).unwrap();
    project.materialize().unwrap();
    let read_options = |path: &std::path::Path| {
        let value: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(path).unwrap()).unwrap();
        value["compilerOptions"].clone()
    };
    let lint_options = [
        ("noUnusedLocals", false),
        ("noUnusedParameters", false),
        ("noImplicitReturns", false),
        ("noFallthroughCasesInSwitch", false),
        ("noPropertyAccessFromIndexSignature", false),
        ("noImplicitOverride", false),
        ("allowUnreachableCode", true),
        ("allowUnusedLabels", true),
    ];

    // The check program keeps the authored policy: it owns these diagnostics.
    let check = read_options(&project.virtual_root().join("tsconfig.json"));
    for (option, emit_value) in lint_options {
        assert_eq!(
            check[option],
            serde_json::Value::Bool(!emit_value),
            "{check:#}"
        );
    }

    let declaration = read_options(
        &project
            .write_declaration_tsconfig(&case_dir.join("dist"), false, false)
            .unwrap(),
    );
    for (option, emit_value) in lint_options {
        assert_eq!(
            declaration[option],
            serde_json::Value::Bool(emit_value),
            "{declaration:#}"
        );
    }
    // Options that change a type stay authored.
    assert_eq!(declaration["strict"], serde_json::Value::Bool(true));
    assert_eq!(
        declaration["exactOptionalPropertyTypes"],
        serde_json::Value::Bool(true)
    );

    let _ = fs::remove_dir_all(&case_dir);
}

#[test]
fn relative_type_libraries_resolve_from_the_selected_config() {
    let root = unique_case_dir("tsconfig-relative-type-libraries");
    let app = root.join("app");
    fs::create_dir_all(&app).unwrap();
    fs::write(
        root.join("base.json"),
        r#"{"compilerOptions":{"types":["./auto-imports.d.ts","../shared.d.ts","vite/client","@scope/pkg",".hidden"]}}"#,
    )
    .unwrap();
    let selected = app.join("tsconfig.web.json");
    fs::write(&selected, r#"{"extends":"../base.json"}"#).unwrap();
    let vue = app.join("App.vue");
    fs::write(&vue, "<template><p /></template>").unwrap();
    let mut project = VirtualProject::new(&root).unwrap();
    let snapshot = crate::batch::snapshot_tsconfig_compiler_options(&root, &selected).unwrap();
    project.set_tsconfig_path(Some(selected));
    project.register_path(&vue).unwrap();
    project.materialize().unwrap();
    let config: serde_json::Value =
        serde_json::from_slice(&fs::read(project.generated_tsconfig_path()).unwrap()).unwrap();
    let absolute = |name: &str| {
        vize_carton::path::canonicalize_non_verbatim(&root)
            .join(name)
            .to_string_lossy()
            .replace('\\', "/")
    };
    assert_eq!(
        config["compilerOptions"]["types"],
        serde_json::json!([
            absolute("app/auto-imports.d.ts"),
            absolute("shared.d.ts"),
            "vite/client",
            "@scope/pkg",
            ".hidden"
        ]),
    );
    assert_eq!(snapshot["types"], config["compilerOptions"]["types"]);
    let _ = fs::remove_dir_all(root);
}

#[test]
fn registered_type_libraries_keep_one_identity_and_custom_roots_keep_precedence() {
    let root = unique_case_dir("registered-type-libraries");
    let app = root.join("app");
    fs::create_dir_all(&app).unwrap();
    let selected = app.join("tsconfig.json");
    let local = app.join("auto-imports.d.ts");
    fs::write(&local, "declare const local: string").unwrap();
    fs::write(
        &selected,
        r#"{"compilerOptions":{"types":["./auto-imports.d.ts","..\\shared.d.ts"]}}"#,
    )
    .unwrap();
    let mut project = VirtualProject::new(&root).unwrap();
    project.set_tsconfig_path(Some(selected.clone()));
    project.register_path(&local).unwrap();
    project.materialize().unwrap();
    let config: serde_json::Value =
        serde_json::from_slice(&fs::read(project.generated_tsconfig_path()).unwrap()).unwrap();
    let canonical = vize_carton::path::canonicalize_non_verbatim(&root);
    let mirror = &project
        .find_by_original(&canonical.join("app/auto-imports.d.ts"))
        .unwrap()
        .virtual_path;
    assert_eq!(
        config["compilerOptions"]["types"],
        serde_json::json!([
            mirror.to_string_lossy().replace('\\', "/"),
            canonical
                .join("shared.d.ts")
                .to_string_lossy()
                .replace('\\', "/")
        ]),
    );
    fs::write(
        &selected,
        r#"{"compilerOptions":{"typeRoots":["./custom-types"],"types":["./local"]}}"#,
    )
    .unwrap();
    let snapshot = crate::batch::snapshot_tsconfig_compiler_options(&root, &selected).unwrap();
    assert_eq!(snapshot["types"], serde_json::json!(["./local"]));
    let _ = fs::remove_dir_all(root);
}

#[cfg(unix)]
#[test]
fn symlinked_tsconfig_resolves_extends_and_types_beside_the_selected_path() {
    let root = unique_case_dir("symlinked-tsconfig-types");
    let app = root.join("app");
    fs::create_dir_all(&app).unwrap();
    fs::write(root.join("base.json"), r#"{"extends":"./parent.json"}"#).unwrap();
    fs::write(
        app.join("parent.json"),
        r#"{"compilerOptions":{"types":["./local.d.ts"]}}"#,
    )
    .unwrap();
    let selected = app.join("tsconfig.json");
    std::os::unix::fs::symlink("../base.json", &selected).unwrap();
    let snapshot = crate::batch::snapshot_tsconfig_compiler_options(&root, &selected).unwrap();
    assert_eq!(
        snapshot["types"],
        serde_json::json!([app.join("local.d.ts")])
    );
    let _ = fs::remove_dir_all(root);
}
