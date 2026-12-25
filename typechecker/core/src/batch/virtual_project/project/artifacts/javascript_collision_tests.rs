//! A refused reserved-path collision must preserve its complete existing owner.

use super::*;

#[test]
fn denied_javascript_projection_collision_preserves_both_registration_orders() {
    for (language, extension) in [("", "ts"), (" lang=\"jsx\"", "tsx")] {
        for javascript_first in [false, true] {
            let directory = tempfile::tempdir().unwrap();
            let root = vize_carton::path::canonicalize_non_verbatim(directory.path());
            let javascript = root.join("Child.vue");
            let authored =
                root.join(vize_carton::cstr!("Child.vue.__vize_javascript__.{extension}").as_str());
            let sfc = vize_carton::cstr!(
                "<script setup{language}>const index = 1;</script><template><slot name=\"actions\" :index=\"index\" /></template>"
            );
            std::fs::write(&javascript, sfc.as_str()).unwrap();
            std::fs::write(&authored, "export const owned = 1;\n").unwrap();
            let (first, second) = if javascript_first {
                (&javascript, &authored)
            } else {
                (&authored, &javascript)
            };
            let mut project = VirtualProject::new(&root).unwrap();
            project.register_path(first).unwrap();
            let before = vize_carton::cstr!("{:?}", project.virtual_files_sorted());
            let index = project.original_index.clone();
            let originals = project.original_contents.clone();
            let rebuilt = project.incremental_source_nodes_rebuilt;
            let candidates = project.incremental_materialized_candidates.clone();
            let error = project.register_path(second).unwrap_err();
            assert!(matches!(error, CorsaError::PathError { path } if path == *second));
            assert_eq!(
                vize_carton::cstr!("{:?}", project.virtual_files_sorted()),
                before
            );
            assert_eq!(project.original_index, index);
            assert_eq!(project.original_contents, originals);
            assert_eq!(project.incremental_source_nodes_rebuilt, rebuilt);
            assert_eq!(project.incremental_materialized_candidates, candidates);
            assert!(project.find_by_original(first).is_some());
            assert!(project.find_by_original(second).is_none());

            // A same-owner refresh is still admitted and cannot confer ownership
            // on the other authored path. Removing it releases only that owner.
            let changed = if javascript_first {
                sfc.replace("index = 1", "index = 2")
            } else {
                "export const owned = 2;\n".into()
            };
            project
                .register_path_with_content(first, changed.as_str())
                .unwrap();
            assert!(project.find_by_original(first).is_some());
            assert!(project.find_by_original(second).is_none());
            let removed = project.remove_registered_source(first);
            assert!(!removed.is_empty());
            assert!(project.find_by_original(first).is_none());
            project.register_path(second).unwrap();
            assert!(project.find_by_original(second).is_some());
            assert!(project.find_by_original(first).is_none());
        }
    }
}

#[test]
fn javascript_sfc_language_and_configuration_refresh_retire_only_the_old_projection() {
    let directory = tempfile::tempdir().unwrap();
    let root = vize_carton::path::canonicalize_non_verbatim(directory.path());
    let path = root.join("Child.vue");
    let config = root.join("tsconfig.json");
    let javascript = "<script setup>const index = 1;</script><template><slot name=\"actions\" :index=\"index\" /></template>";
    let typescript = javascript.replace("<script setup>", "<script setup lang=\"ts\">");
    std::fs::write(&config, r#"{"compilerOptions":{"allowJs":false}}"#).unwrap();
    let mut project = VirtualProject::new(&root).unwrap();
    project
        .register_path_with_content(&path, javascript)
        .unwrap();
    let denied = project
        .find_by_original(&path)
        .unwrap()
        .virtual_path
        .clone();
    assert!(super::super::super::module_projection::is_javascript_projection_path(&denied));

    project
        .register_path_with_content(&path, &typescript)
        .unwrap();
    let typed = project
        .find_by_original(&path)
        .unwrap()
        .virtual_path
        .clone();
    assert_ne!(typed, denied);
    assert!(!project.virtual_files.contains_key(&denied));
    assert!(!project.original_contents.contains_key(&denied));
    assert_eq!(project.pre_rewrite_sources.get(&denied), None);
    assert_eq!(project.unchecked_javascript_files.get(&typed), None);

    project
        .register_path_with_content(&path, javascript)
        .unwrap();
    assert_eq!(
        project.find_by_original(&path).unwrap().virtual_path,
        denied
    );
    assert!(!project.virtual_files.contains_key(&typed));
    std::fs::write(
        &config,
        r#"{"compilerOptions":{"allowJs":true,"checkJs":false}}"#,
    )
    .unwrap();
    project.refresh_compiler_configuration();
    project
        .register_path_with_content(&path, javascript)
        .unwrap();
    assert_eq!(project.find_by_original(&path).unwrap().virtual_path, typed);
    assert!(!project.virtual_files.contains_key(&denied));
    assert_eq!(project.unchecked_javascript_files.get(&typed), Some(&typed));

    // A JSDoc tag makes the same component a JavaScript module.
    let tagged = javascript.replace("const index", "/** @type {number} */ const index");
    project.register_path_with_content(&path, &tagged).unwrap();
    let module = typed.with_extension("js");
    assert_eq!(
        project.find_by_original(&path).unwrap().virtual_path,
        module
    );
    assert!(!project.virtual_files.contains_key(&typed));
    assert_eq!(project.unchecked_javascript_files.get(&typed), None);
    assert_eq!(
        project.unchecked_javascript_files.get(&module),
        Some(&module)
    );
    assert_eq!(project.original_index.len(), 1);
    assert_eq!(project.source_artifacts.len(), 1);
}

#[test]
fn an_authored_twin_never_replaces_a_registered_javascript_module() {
    for (language, script, typescript) in [("", "js", "ts"), (" lang=\"jsx\"", "jsx", "tsx")] {
        let directory = tempfile::tempdir().unwrap();
        let root = vize_carton::path::canonicalize_non_verbatim(directory.path());
        std::fs::write(
            root.join("tsconfig.json"),
            r#"{"compilerOptions":{"allowJs":true}}"#,
        )
        .unwrap();
        let sfc = root.join("Child.vue");
        let twin = root.join(vize_carton::cstr!("Child.vue.{script}").as_str());
        let source = vize_carton::cstr!(
            "<script setup{language}>/** @type {{number}} */ const index = 1;</script>"
        );
        std::fs::write(&sfc, source.as_str()).unwrap();
        let mut project = VirtualProject::new(&root).unwrap();
        project.register_path(&sfc).unwrap();
        let module = project
            .virtual_root
            .join(vize_carton::cstr!("Child.vue.{script}").as_str());
        assert_eq!(project.find_by_original(&sfc).unwrap().virtual_path, module);

        std::fs::write(&twin, "export const owned = 1;\n").unwrap();
        let error = project.register_path(&twin).unwrap_err();
        assert!(matches!(error, CorsaError::PathError { path } if path == twin));
        assert_eq!(project.find_by_original(&sfc).unwrap().original_path, sfc);
        assert!(project.find_by_original(&twin).is_none());

        // The SFC reads the twin on disk and releases the path to it.
        project.register_path(&sfc).unwrap();
        project.register_path(&twin).unwrap();
        assert_eq!(
            project.find_by_original(&sfc).unwrap().virtual_path,
            project
                .virtual_root
                .join(vize_carton::cstr!("Child.vue.{typescript}").as_str())
        );
        let owned = project.find_by_original(&twin).unwrap();
        assert_eq!(
            (&owned.original_path, &owned.virtual_path),
            (&twin, &module)
        );
    }
}

/// The module of a linked SFC takes the path of the real file, so the twin
/// beside the real file owns it.
#[cfg(unix)]
#[test]
fn a_linked_sfc_leaves_the_module_path_to_the_twin_of_its_real_file() {
    let directory = tempfile::tempdir().unwrap();
    let root = vize_carton::path::canonicalize_non_verbatim(directory.path());
    std::fs::write(
        root.join("tsconfig.json"),
        r#"{"compilerOptions":{"allowJs":true}}"#,
    )
    .unwrap();
    std::fs::create_dir(root.join("real")).unwrap();
    let sfc = root.join("real/Child.vue");
    let twin = root.join("real/Child.vue.js");
    std::fs::write(
        &sfc,
        "<script setup>/** @type {number} */ const index = 1;</script>",
    )
    .unwrap();
    std::fs::write(&twin, "export const owned = 1;\n").unwrap();
    let mut project = VirtualProject::new(&root).unwrap();
    let alias = root.join("alias.vue");
    std::os::unix::fs::symlink(&sfc, &alias).unwrap();

    project.register_path(&alias).unwrap();
    project.register_path(&twin).unwrap();
    assert_eq!(
        project.find_by_original(&alias).unwrap().virtual_path,
        project.virtual_root.join("real/Child.vue.ts")
    );
    assert_eq!(
        project.find_by_original(&twin).unwrap().virtual_path,
        project.virtual_root.join("real/Child.vue.js")
    );
}
