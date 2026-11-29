//! Regression controls for snapshots of references in generated declarations.

use super::{nuxt4_project, write};
use vize_canon::virtual_ts::VirtualTsOptions;
use vize_l0::config::VueVersion;

fn snapshots(
    root: &std::path::Path,
    program: &[std::path::PathBuf],
) -> Vec<(std::path::PathBuf, vize_l0::String)> {
    let mut options = VirtualTsOptions::default();
    super::super::detect(
        &mut options,
        root,
        root,
        Some(&root.join("tsconfig.json")),
        Some(program),
        false,
        VueVersion::V3,
    )
    .unwrap()
    .declaration_snapshots
}

#[test]
fn spaced_reference_paths_are_canonicalized_before_mirror_rewriting() {
    let (root, program) = nuxt4_project("spaced-reference-snapshot");
    let parent = write(
        &root,
        "node_modules/nitro-kit/index.d.ts",
        "/// <reference  path=\"child.d.ts\" preserve=\"true\" />\nexport {};\n",
    );
    let child = write(
        &root,
        "node_modules/nitro-kit/child.d.ts",
        "/// <reference path=\"shim.d.ts\" />\nexport {}; declare global { const safeChild: true }\n",
    );
    write(
        &root,
        "node_modules/nitro-kit/shim.d.ts",
        "declare module 'vue' { const wrong: unknown; export default wrong; }\n",
    );
    let snapshots = snapshots(&root, &program);
    let expected = vize_l0::cstr!(
        "/// <reference path=\"{}\" preserve=\"true\" />\nexport {{}};\n",
        child.display()
    );
    assert_eq!(
        snapshots
            .iter()
            .find(|(path, _)| path == &parent)
            .unwrap()
            .1,
        expected
    );
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn canonical_path_references_preserve_attributes_written_before_path() {
    let (root, program) = nuxt4_project("attribute-order-reference-snapshot");
    let parent = write(
        &root,
        "node_modules/nitro-kit/index.d.ts",
        "/// <reference preserve=\"true\"  path=\"child.d.ts\" />\nexport {};\n",
    );
    let child = write(
        &root,
        "node_modules/nitro-kit/child.d.ts",
        "/// <reference path=\"shim.d.ts\" />\nexport {}; declare global { const safeChild: true }\n",
    );
    write(
        &root,
        "node_modules/nitro-kit/shim.d.ts",
        "declare module 'vue' { const wrong: unknown; export default wrong; }\n",
    );
    let snapshots = snapshots(&root, &program);
    let expected = vize_l0::cstr!(
        "/// <reference path=\"{}\" preserve=\"true\" />\nexport {{}};\n",
        child.display()
    );
    assert_eq!(
        snapshots
            .iter()
            .find(|(path, _)| path == &parent)
            .unwrap()
            .1,
        expected
    );
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn same_package_require_and_import_references_keep_distinct_ordered_targets() {
    let (root, program) = nuxt4_project("mode-reference-snapshot");
    let parent = write(
        &root,
        "node_modules/nitro-kit/index.d.ts",
        "/// <reference types=\"mode-kit\" resolution-mode=\"require\" />\n/// <reference types=\"mode-kit\" resolution-mode=\"import\" />\n/// <reference types=\"mode-kit\" resolution-mode=\"invalid\" />\nexport {};\n",
    );
    write(
        &root,
        "node_modules/mode-kit/package.json",
        r#"{ "types": "./wrong.d.ts", "exports": { ".": { "import": { "types": "./import.d.mts" }, "require": { "types": "./require.d.cts" } } } }"#,
    );
    write(
        &root,
        "node_modules/mode-kit/wrong.d.ts",
        "export {}; declare global { const wrongMode: 'wrong' }\n",
    );
    let import = write(
        &root,
        "node_modules/mode-kit/import.d.mts",
        "export {}; declare global { const importMode: 'import' }\n",
    );
    let require = write(
        &root,
        "node_modules/mode-kit/require.d.cts",
        "/// <reference path=\"shim.d.ts\" />\nexport {}; declare global { const requireMode: 'require' }\n",
    );
    write(
        &root,
        "node_modules/mode-kit/shim.d.ts",
        "declare module 'vue' { const wrong: unknown; export default wrong; }\n",
    );
    let snapshots = snapshots(&root, &program);
    assert_eq!(
        snapshots
            .iter()
            .find(|(path, _)| path == &parent)
            .unwrap()
            .1,
        vize_l0::cstr!(
            "/// <reference path=\"{}\" />\n/// <reference path=\"{}\" />\n/// <reference types=\"mode-kit\" resolution-mode=\"invalid\" />\nexport {{}};\n",
            require.display(),
            import.display()
        )
    );
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn explicit_modes_use_the_effective_project_conditions_in_ambient_and_snapshot_walks() {
    for (name, resolution, custom, selected) in [
        ("node-conditions", "NodeNext", false, "node"),
        ("bundler-conditions", "Bundler", false, "default"),
        ("node-custom-conditions", "NodeNext", true, "browser"),
        ("bundler-custom-conditions", "Bundler", true, "browser"),
    ] {
        let (root, program) = nuxt4_project(name);
        write(
            &root,
            "first.json",
            r#"{"compilerOptions":{"moduleResolution":"NodeNext","customConditions":["browser"]}}"#,
        );
        write(
            &root,
            "second.json",
            &serde_json::json!({
                "compilerOptions": {
                    "moduleResolution": resolution,
                    "module": if resolution == "NodeNext" { "NodeNext" } else { "ESNext" },
                    "customConditions": if custom { vec!["browser"] } else { Vec::new() }
                }
            })
            .to_string(),
        );
        write(
            &root,
            "tsconfig.json",
            r#"{"extends":["./first.json","./second.json"],"include":[".nuxt/nuxt.d.ts","app/**/*"]}"#,
        );
        let parent = write(
            &root,
            "node_modules/nitro-kit/index.d.ts",
            "/// <reference types=\"mode-kit\" resolution-mode=\"require\" />\nexport {};\n",
        );
        write(
            &root,
            "node_modules/mode-kit/package.json",
            r#"{"exports":{".":{"browser":"./browser.d.ts","node":"./node.d.ts","default":"./default.d.ts"}}}"#,
        );
        for target in ["node", "default", "browser"] {
            write(
                &root,
                &vize_l0::cstr!("node_modules/mode-kit/{target}.d.ts"),
                &vize_l0::cstr!(
                    "/// <reference path=\"shim.d.ts\" />\nexport {{}}; declare global {{ const {target}Mode: true }}\n"
                ),
            );
        }
        write(
            &root,
            "node_modules/mode-kit/shim.d.ts",
            "declare module 'vue' { const wrong: unknown; export default wrong; }\n",
        );
        let expected_target =
            root.join(vize_l0::cstr!("node_modules/mode-kit/{selected}.d.ts").as_str());
        let snapshots = snapshots(&root, &program);
        assert_eq!(
            snapshots
                .iter()
                .find(|(path, _)| path == &parent)
                .unwrap()
                .1,
            vize_l0::cstr!(
                "/// <reference path=\"{}\" />\nexport {{}};\n",
                expected_target.display()
            )
        );
        let ambient = super::super::super::tsconfig_inputs::collect_ambient_declaration_files(
            &root,
            Some(&root.join("tsconfig.json")),
            &mut Default::default(),
        );
        for target in ["node", "default", "browser"] {
            assert_eq!(
                ambient.contains(
                    &root.join(vize_l0::cstr!("node_modules/mode-kit/{target}.d.ts").as_str())
                ),
                target == selected
            );
        }
        std::fs::remove_dir_all(root).unwrap();
    }
}
