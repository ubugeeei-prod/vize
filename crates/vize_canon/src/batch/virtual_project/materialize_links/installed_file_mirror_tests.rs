//! A program file that is itself an installed dependency file (#13044).

use std::fs;

use super::super::VirtualProject;

/// Nuxt's generated declarations name `../node_modules/<pkg>/…` by path, so
/// the mirror rewrites that one file of the package. Its `package.json` and
/// sibling declarations must stay linked, or a bare `import "pkg"` from any
/// source reports `TS2307` (Mealie's `vuetify` and `@nuxtjs/i18n`).
#[test]
fn a_mirrored_installed_file_keeps_its_package_siblings_linked() {
    let workspace = tempfile::tempdir().unwrap();
    let root = workspace.path().to_path_buf();
    let package = root.join("node_modules").join("pkg");
    fs::create_dir_all(package.join("lib")).unwrap();
    fs::write(root.join("package.json"), r#"{ "name": "app" }"#).unwrap();
    fs::write(
        package.join("package.json"),
        r#"{ "name": "pkg", "types": "./lib/index.d.ts" }"#,
    )
    .unwrap();
    fs::write(
        package.join("lib/index.d.ts"),
        "export declare const a: 1;\n",
    )
    .unwrap();
    fs::write(
        package.join("lib/extra.d.ts"),
        "export declare const b: 2;\n",
    )
    .unwrap();
    let root = fs::canonicalize(&root).unwrap();
    let package = root.join("node_modules").join("pkg");

    let mut project = VirtualProject::new(&root).unwrap();
    project
        .register_declaration_file(
            &package.join("lib/extra.d.ts"),
            "export declare const b: 2;\n",
        )
        .unwrap();
    let virtual_root = project.virtual_root.clone();
    let virtual_package = virtual_root.join("node_modules").join("pkg");
    let mirrored = project
        .virtual_files
        .keys()
        .filter(|path| path.starts_with(&virtual_package))
        .cloned()
        .collect::<Vec<_>>();
    assert_eq!(
        mirrored,
        vec![virtual_package.join("lib/extra.d.ts")],
        "the installed file is mirrored at its own coordinates",
    );

    let plan = project.workspace_alias_plan();
    let mut links = project
        .desired_package_links(&plan)
        .into_iter()
        .filter(|(path, _)| path.starts_with(&virtual_package))
        .collect::<Vec<_>>();
    links.sort();
    assert_eq!(
        links,
        vec![
            (
                virtual_package.join("lib/index.d.ts"),
                package.join("lib/index.d.ts"),
            ),
            (
                virtual_package.join("package.json"),
                package.join("package.json"),
            ),
        ],
        "only the mirrored file is owned; its manifest and siblings stay linked",
    );
}

/// With pnpm, `node_modules/<pkg>` links into `node_modules/.pnpm`, and Nuxt's
/// generated declarations name the store path. A file the program reaches
/// through the linked spelling is mirrored at its real path; it must still own
/// only itself there, or the rest of the store entry (a component's
/// `.vue.d.ts`, the package's other declarations) disappears from the mirror.
#[cfg(unix)]
#[test]
fn a_mirrored_installed_file_reached_through_a_pnpm_link_keeps_its_store_siblings_linked() {
    let workspace = tempfile::tempdir().unwrap();
    let root = fs::canonicalize(workspace.path()).unwrap();
    let store = root.join("node_modules/.pnpm/pkg@1.0.0/node_modules/pkg");
    fs::create_dir_all(store.join("lib")).unwrap();
    fs::create_dir_all(root.join("node_modules/.pnpm/other@1.0.0")).unwrap();
    fs::write(root.join("package.json"), r#"{ "name": "app" }"#).unwrap();
    fs::write(
        store.join("package.json"),
        r#"{ "name": "pkg", "types": "./lib/index.d.ts" }"#,
    )
    .unwrap();
    fs::write(store.join("lib/index.d.ts"), "export declare const a: 1;\n").unwrap();
    fs::write(store.join("lib/extra.d.ts"), "export declare const b: 2;\n").unwrap();
    fs::write(
        store.join("lib/widget.vue.d.ts"),
        "declare const _default: {};\nexport default _default;\n",
    )
    .unwrap();
    std::os::unix::fs::symlink(&store, root.join("node_modules/pkg")).unwrap();

    let mut project = VirtualProject::new(&root).unwrap();
    project
        .register_declaration_file(
            &root.join("node_modules/pkg/lib/extra.d.ts"),
            "export declare const b: 2;\n",
        )
        .unwrap();
    let virtual_root = project.virtual_root.clone();
    let virtual_store = virtual_root.join("node_modules/.pnpm/pkg@1.0.0/node_modules/pkg");
    let mirrored = project
        .virtual_files
        .keys()
        .filter(|path| path.starts_with(&virtual_store))
        .cloned()
        .collect::<Vec<_>>();
    assert_eq!(
        mirrored,
        vec![virtual_store.join("lib/extra.d.ts")],
        "the installed file is mirrored at its real path",
    );

    let plan = project.workspace_alias_plan();
    let links = project.desired_package_links(&plan);
    let mut store_links = links
        .iter()
        .filter(|(path, _)| path.starts_with(&virtual_store))
        .map(|(path, target)| (path.clone(), target.clone()))
        .collect::<Vec<_>>();
    store_links.sort();
    assert_eq!(
        store_links,
        vec![
            (
                virtual_store.join("lib/index.d.ts"),
                store.join("lib/index.d.ts"),
            ),
            (
                virtual_store.join("lib/widget.vue.d.ts"),
                store.join("lib/widget.vue.d.ts"),
            ),
            (
                virtual_store.join("package.json"),
                store.join("package.json")
            ),
        ],
        "only the mirrored file is owned; its store siblings stay linked",
    );
    let other = virtual_root.join("node_modules/.pnpm/other@1.0.0");
    assert_eq!(
        links.get(&other),
        Some(&root.join("node_modules/.pnpm/other@1.0.0")),
        "the rest of the store stays linked",
    );
}

#[test]
fn installed_component_probe_keeps_the_native_package_entry() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    let package = root.join("node_modules/tiny-ui");
    fs::create_dir_all(&package).unwrap();
    fs::write(
        package.join("package.json"),
        r#"{"name":"tiny-ui","exports":{".":"./index.d.ts","./Panel.vue":"./Panel.vue"}}"#,
    )
    .unwrap();
    fs::write(
        package.join("Panel.vue"),
        "<template><section /></template>",
    )
    .unwrap();
    fs::write(
        package.join("Button.vue"),
        "<template><button /></template>",
    )
    .unwrap();
    fs::write(
        package.join("Button.vue.d.ts"),
        "declare const Button: import('vue').DefineComponent; export default Button;",
    )
    .unwrap();
    let entry = "export { default as Button } from './Button.vue';";
    fs::write(package.join("index.d.ts"), entry).unwrap();
    let importer = root.join("App.vue");
    fs::write(&importer, "<script setup lang='ts'>import Panel from 'tiny-ui/Panel.vue'</script><template><Panel /></template>").unwrap();

    // Only the raw component requires a synthetic route. The root import
    // must remain available to the native resolver in the same program.
    let mut project = VirtualProject::new(&root).unwrap();
    project.register_path(&importer).unwrap();
    project.reconcile_package_routes_for_importers(&[importer]);
    project.register_package_route_targets().unwrap();
    project.finalize_package_routes().unwrap();
    project.materialize().unwrap();
    let mirror = project.virtual_root().join("node_modules/tiny-ui");
    assert!(mirror.join("Panel.d.vue.ts").is_file());
    assert_eq!(
        fs::read_to_string(mirror.join("index.d.ts")).unwrap(),
        entry
    );
    assert!(mirror.join("Button.vue.d.ts").is_file());
    assert!(!package.join("Panel.d.vue.ts").exists());
}
