use std::fs;

use super::{VirtualProject, assert_ts_parses, unique_case_dir};
use vize_carton::config::VueVersion;

#[test]
fn materialize_stays_out_of_checked_tree_when_install_is_absent() {
    let case_dir = unique_case_dir("materialize-without-node-modules");
    let _ = fs::remove_dir_all(&case_dir);
    let src_dir = case_dir.join("src");
    fs::create_dir_all(&src_dir).unwrap();
    let main_path = src_dir.join("main.ts");
    fs::write(&main_path, "export const answer = 42;\n").unwrap();

    let mut project = VirtualProject::new(&case_dir).unwrap();
    project.register_path(&main_path).unwrap();
    project.materialize().unwrap();

    assert!(
        !case_dir.join("node_modules").exists(),
        "batch materialization must not create a project-level node_modules"
    );
    assert_eq!(
        project.virtual_root().starts_with(&case_dir),
        false,
        "check must not create generated files in the checked tree"
    );
    assert!(
        project
            .virtual_root()
            .join("node_modules/vue/index.d.ts")
            .exists()
    );
    assert!(!case_dir.join(".vize").exists());

    let _ = fs::remove_dir_all(&case_dir);
}

#[test]
fn materialize_stays_out_of_git_storage_without_dirtying_the_checkout() {
    let case_dir = unique_case_dir("materialize-git-storage");
    let _ = fs::remove_dir_all(&case_dir);
    fs::create_dir_all(case_dir.join(".git")).unwrap();
    let src_dir = case_dir.join("src");
    fs::create_dir_all(&src_dir).unwrap();
    let main_path = src_dir.join("main.ts");
    fs::write(&main_path, "export const answer = 42;\n").unwrap();

    let mut project = VirtualProject::new(&case_dir).unwrap();
    project.register_path(&main_path).unwrap();
    project.materialize().unwrap();

    assert!(
        !case_dir.join("node_modules").exists(),
        "batch materialization must not create a project-level node_modules"
    );
    assert!(
        !case_dir.join(".vize").exists(),
        "Git checkouts must stay clean after batch materialization"
    );
    assert_eq!(
        project.virtual_root().starts_with(&case_dir),
        false,
        "check must not write generated files into the checkout or its .git directory"
    );
    assert!(
        project
            .virtual_root()
            .join("node_modules/vue/index.d.ts")
            .exists()
    );

    let _ = fs::remove_dir_all(&case_dir);
}

#[test]
fn materialize_resolves_project_and_ancestor_installs_outside_source_tree() {
    let holder = tempfile::tempdir().unwrap();
    let ancestor = holder.path();
    let middle = ancestor.join("tests");
    let project_root = middle.join("fixture");
    for (install, name, value) in [
        (middle.as_path(), "@vueuse/core", "near"),
        (ancestor, "@vueuse/core", "far"),
        (ancestor, "@vueuse/math", "math"),
        (ancestor, "@vue/apollo-composable", "apollo"),
        (ancestor, "vue-router", "router"),
    ] {
        let dependency = install.join("node_modules").join(name);
        fs::create_dir_all(&dependency).unwrap();
        fs::write(
            dependency.join("package.json"),
            format!(r#"{{"name":"{name}","types":"index.d.ts"}}"#),
        )
        .unwrap();
        fs::write(
            dependency.join("index.d.ts"),
            format!("export declare const value: '{value}';\n"),
        )
        .unwrap();
    }
    fs::write(ancestor.join("package.json"), "{}\n").unwrap();
    fs::write(middle.join("package.json"), "{}\n").unwrap();
    fs::create_dir_all(project_root.join("src")).unwrap();
    let source = project_root.join("src/main.ts");
    fs::write(
        &source,
        "import { value } from '@vueuse/core';\nvoid value;\n",
    )
    .unwrap();

    let mut project = VirtualProject::new(&project_root).unwrap();
    project.register_path(&source).unwrap();
    project.materialize().unwrap();

    for (name, value) in [
        ("@vueuse/core", "near"),
        ("@vueuse/math", "math"),
        ("@vue/apollo-composable", "apollo"),
        ("vue-router", "router"),
    ] {
        let mirror_dependency = project
            .virtual_root()
            .join("node_modules")
            .join(name)
            .join("index.d.ts");
        assert_eq!(
            fs::read_to_string(mirror_dependency).unwrap(),
            format!("export declare const value: '{value}';\n"),
            "missing or wrong ancestor install for {name}"
        );
    }
    assert_eq!(project.virtual_root().starts_with(&project_root), false);
}

#[test]
fn cli_build_info_survives_rematerialization() {
    let case_dir = unique_case_dir("materialize-cli-build-info");
    let _ = fs::remove_dir_all(&case_dir);
    let src_dir = case_dir.join("src");
    fs::create_dir_all(&src_dir).unwrap();
    let main_path = src_dir.join("main.ts");
    fs::write(&main_path, "export const answer = 42;\n").unwrap();

    let mut project = VirtualProject::new(&case_dir).unwrap();
    project.register_path(&main_path).unwrap();
    project.materialize().unwrap();
    let config = project.generated_tsconfig_path();
    let shard = config.with_file_name("tsconfig.shard1.json");
    let build_info = project.cli_build_info_path(&config);
    assert_eq!(
        build_info.parent(),
        Some(project.virtual_root().join(".vize-buildinfo").as_path())
    );
    assert_eq!(
        build_info.extension(),
        Some(std::ffi::OsStr::new("tsbuildinfo"))
    );
    assert_ne!(project.cli_build_info_path(&shard), build_info);
    fs::create_dir_all(build_info.parent().unwrap()).unwrap();
    fs::write(&build_info, "{}").unwrap();

    project.materialize().unwrap();
    assert_eq!(project.cli_build_info_path(&config), build_info);
    assert_eq!(fs::read_to_string(&build_info).unwrap(), "{}");

    let _ = fs::remove_dir_all(&case_dir);
}

#[test]
fn jsx_typecheck_on_only_checks_intrinsic_props_when_helpers_are_hoisted() {
    let source = r#"export const view = <p title="ok" />;"#;
    for (name, dialect, legacy, patterned, hoisted) in [
        ("vue2", VueVersion::V2, false, false, false),
        ("vue27", VueVersion::V2_7, false, false, false),
        ("legacy", VueVersion::V3, true, false, false),
        ("vue3", VueVersion::V3, false, false, true),
        ("patterned", VueVersion::V2_7, true, true, true),
    ] {
        let case_dir = unique_case_dir(name);
        let _ = fs::remove_dir_all(&case_dir);
        fs::create_dir_all(&case_dir).unwrap();
        let tsx_path = case_dir.join("Comp.tsx");
        let mut project = VirtualProject::new(&case_dir).unwrap();
        project.set_dialect(dialect);
        project.set_legacy_vue2(legacy);
        project.set_experimental_patterned_template(patterned);
        project.set_jsx_typecheck(true);
        project
            .register_path_with_content(&tsx_path, source)
            .unwrap();
        let virtual_file = project.find_by_original(&tsx_path).unwrap();
        let baseline = super::super::jsx_codegen::generate_jsx_virtual_ts(
            &tsx_path,
            source,
            vize_compiler_jsx::JsxLang::Tsx,
        )
        .unwrap();
        let expected = if hoisted {
            baseline.code.replace(
                "__vize_jsx_expr__();",
                r#"__vize_jsx_expr__((null as unknown as <M, T extends string, P extends string>(value: [M] extends [{ [K in T]: infer E }] ? P extends keyof E ? E[P] : unknown : unknown) => void)<
// @ts-ignore Older or absent Vue has no NativeElements.
import('vue').NativeElements, "p", "title"
>("ok"));"#,
            )
        } else {
            baseline.code.to_string()
        };
        assert_eq!(virtual_file.content.as_str(), expected, "{name}");
        assert_ts_parses(&virtual_file.content);
        project.materialize().unwrap();
        assert_eq!(project.shared_helpers_path().is_file(), hoisted, "{name}");

        let _ = fs::remove_dir_all(&case_dir);
    }
}
