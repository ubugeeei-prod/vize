//! Hidden configured manifests retain module and missing reference roots.
#![expect(clippy::unwrap_used, reason = "fixture assertions panic")]
use super::collect_hidden_ambient_declaration_files;
use crate::commands::check::tsconfig_inputs::TsconfigInputCache;

#[test]
fn hidden_path_manifests_keep_module_and_missing_reference_roots() {
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path().canonicalize().unwrap();
    std::fs::create_dir_all(root.join(".nuxt/types")).unwrap();
    std::fs::create_dir_all(root.join("src")).unwrap();
    std::fs::write(
        root.join(".nuxt/types/builder-env.d.ts"),
        "import \"../../vendor/client/index\";\n",
    )
    .unwrap();
    std::fs::write(
        root.join("src/a.ts"),
        "export const text: string = 'source';\n",
    )
    .unwrap();
    std::fs::write(
        root.join("tsconfig.json"),
        r#"{"include":[".nuxt/env.d.ts","src/**/*"]}"#,
    )
    .unwrap();
    for reference in ["types/builder-env.d.ts", "types/missing.d.ts"] {
        std::fs::write(
            root.join(".nuxt/env.d.ts"),
            vize_l0::cstr!("/// <reference path=\"{reference}\" />\nexport {{}};\n").as_bytes(),
        )
        .unwrap();
        let files = collect_hidden_ambient_declaration_files(
            &root,
            Some(&root.join("tsconfig.json")),
            None,
            &mut TsconfigInputCache::default(),
        );
        assert_eq!(files, vec![root.join(".nuxt/env.d.ts")]);
    }
}

#[test]
fn a_referenced_projects_manifest_beside_its_hidden_config_is_not_an_input() {
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path().canonicalize().unwrap();
    let config = root.join(".nuxt/tsconfig.app.json");
    let manifest = root.join(".nuxt/nuxt.d.ts");
    std::fs::create_dir_all(root.join(".nuxt/types")).unwrap();
    std::fs::create_dir_all(root.join("app")).unwrap();
    std::fs::write(
        &manifest,
        "/// <reference path=\"types/build.d.ts\" />\nexport {};\n",
    )
    .unwrap();
    std::fs::write(
        root.join(".nuxt/types/build.d.ts"),
        "declare const build: string;\n",
    )
    .unwrap();
    std::fs::write(root.join("app/a.ts"), "export const a = build;\n").unwrap();
    std::fs::write(&config, r#"{"include":["./nuxt.d.ts","../app/**/*"]}"#).unwrap();
    let collect = |inputs: &[std::path::PathBuf]| {
        collect_hidden_ambient_declaration_files(
            &root.join(".nuxt"),
            Some(&config),
            Some(inputs),
            &mut TsconfigInputCache::default(),
        )
    };
    let build = root.join(".nuxt/types/build.d.ts");
    // The solution's inputs never held the manifest.
    assert_eq!(
        collect(&[root.join("app/a.ts")]),
        vec![build.clone(), manifest.clone()]
    );
    // A run of the config itself checks the manifest as an input.
    assert_eq!(collect(&[root.join("app/a.ts"), manifest]), vec![build]);
}
