//! #13093: Nuxt import manifests a tsconfig selects decide mapper ownership.
#![expect(clippy::unwrap_used, reason = "fixture assertions panic")]
use std::path::Path;

use super::collect_content_mapper_ambient_declarations;
use crate::commands::check::tsconfig_inputs::type_references::DeclarationContents;
use crate::commands::check::tsconfig_inputs::{
    ProgramInputWalk, TsconfigInputCache, collect_program_inputs, declares_vue_template_ref_global,
};

const VUE_TEMPLATE_REF: &str = "export {}\ndeclare global {\n  const useTemplateRef: typeof import(\"vue\").useTemplateRef\n}\n";

fn write(root: &Path, relative: &str, content: &str) {
    let path = root.join(relative);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, content).unwrap();
}

fn collect(root: &Path, tsconfig: &str) -> Vec<std::path::PathBuf> {
    write(root, "tsconfig.json", tsconfig);
    let config = root.join("tsconfig.json");
    let declarations = collect_content_mapper_ambient_declarations(
        root,
        &config,
        None,
        &mut TsconfigInputCache::default(),
    );
    // Reading a walk shared with the prefetch listing, whichever reader walks
    // first, decides the same declarations.
    for listed_first in [false, true] {
        let include_walk = ProgramInputWalk::default();
        if listed_first {
            collect_program_inputs(&config, &include_walk);
        }
        let shared = collect_content_mapper_ambient_declarations(
            root,
            &config,
            Some(&include_walk),
            &mut TsconfigInputCache::default(),
        );
        assert_eq!(shared.files, declarations.files, "{tsconfig}");
        assert_eq!(
            shared.declares_vue_template_ref, declarations.declares_vue_template_ref,
            "{tsconfig}"
        );
    }
    // The single read pass decides what re-reading the returned graph does.
    assert_eq!(
        declarations.declares_vue_template_ref,
        declares_vue_template_ref_global(&declarations.files),
        "{tsconfig}: {:?}",
        declarations.files
    );
    declarations.files
}

#[test]
fn every_selected_nuxt_import_manifest_owns_the_vue_template_ref() {
    for manifest in [".nuxt/imports.d.ts", ".nuxt/types/imports.d.ts"] {
        let reference = manifest.strip_prefix(".nuxt/").unwrap();
        for (form, tsconfig) in [
            (
                "files",
                vize_shared_lib::cstr!(r#"{{"files":["{manifest}"]}}"#),
            ),
            (
                "literal include",
                vize_shared_lib::cstr!(r#"{{"include":["src/**/*.vue","{manifest}"]}}"#),
            ),
            (
                "wildcard include",
                vize_shared_lib::cstr!(r#"{{"include":["src/**/*.vue",".nuxt/**/*.d.ts"]}}"#),
            ),
            (
                "nuxt.d.ts reference",
                vize_shared_lib::cstr!(r#"{{"include":["src/**/*.vue",".nuxt/nuxt.d.ts"]}}"#),
            ),
        ] {
            let directory = tempfile::tempdir().unwrap();
            let root = directory.path().canonicalize().unwrap();
            write(&root, manifest, VUE_TEMPLATE_REF);
            write(
                &root,
                ".nuxt/nuxt.d.ts",
                &vize_shared_lib::cstr!("/// <reference path=\"{reference}\" />\nexport {{}}\n"),
            );
            write(&root, "src/form.vue", "<template><form /></template>\n");

            let files = collect(&root, &tsconfig);
            assert_eq!(
                files
                    .iter()
                    .filter(|path| **path == root.join(manifest))
                    .count(),
                1,
                "{manifest} via {form}: {files:?}"
            );
            assert!(
                declares_vue_template_ref_global(&files),
                "{manifest} via {form}: {files:?}"
            );
        }
    }
}

/// A host entered through a linked working directory names the config under
/// the link; the selected manifest still owns the ref.
#[cfg(unix)]
#[test]
fn linked_project_directory_keeps_selected_nuxt_import_manifests() {
    for tsconfig in [
        r#"{"files":[".nuxt/imports.d.ts"]}"#,
        r#"{"include":["src/**/*.vue",".nuxt/imports.d.ts"]}"#,
        r#"{"include":["src/**/*.vue",".nuxt/**/*.d.ts"]}"#,
    ] {
        let directory = tempfile::tempdir().unwrap();
        let base = directory.path().canonicalize().unwrap();
        let real = base.join("real");
        let link = base.join("link");
        write(&real, ".nuxt/imports.d.ts", VUE_TEMPLATE_REF);
        write(&real, "src/form.vue", "<template><form /></template>\n");
        std::os::unix::fs::symlink(&real, &link).unwrap();

        let files = collect(&link, tsconfig);
        assert!(
            declares_vue_template_ref_global(&files),
            "{tsconfig}: {files:?}"
        );
    }
}

#[test]
fn unselected_or_excluded_nuxt_import_manifests_do_not_own_the_vue_template_ref() {
    for tsconfig in [
        r#"{"include":["src/**/*.vue"]}"#,
        r#"{"include":["src/**/*.vue",".nuxt/types/*.d.ts"],"exclude":[".nuxt/types/imports.d.ts"]}"#,
        r#"{"include":["src/**/*.vue",".nuxt/imports.d.ts"]}"#,
    ] {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path().canonicalize().unwrap();
        write(&root, ".nuxt/types/imports.d.ts", VUE_TEMPLATE_REF);
        write(&root, "src/form.vue", "<template><form /></template>\n");

        let files = collect(&root, tsconfig);
        assert_eq!(
            files
                .iter()
                .filter(|path| **path == root.join(".nuxt/types/imports.d.ts"))
                .count(),
            0,
            "{tsconfig}: {files:?}"
        );
        assert!(
            !declares_vue_template_ref_global(&files),
            "{tsconfig}: {files:?}"
        );
    }
}

/// A solution-style root (Nuxt's generated `tsconfig.json`) expands into its
/// references exactly as input collection does, so a manifest a referenced
/// project selects owns the ref. A root with its own inputs does not.
#[test]
fn referenced_projects_select_nuxt_import_manifests_like_input_collection() {
    for (root_config, owned) in [
        (
            r#"{"files":[],"references":[{"path":"./tsconfig.app.json"}]}"#,
            true,
        ),
        (
            r#"{"include":["src/**/*.vue"],"references":[{"path":"./tsconfig.app.json"}]}"#,
            false,
        ),
    ] {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path().canonicalize().unwrap();
        write(&root, ".nuxt/types/imports.d.ts", VUE_TEMPLATE_REF);
        write(&root, "src/form.vue", "<template><form /></template>\n");
        write(
            &root,
            "tsconfig.app.json",
            r#"{"files":[".nuxt/types/imports.d.ts"],"include":["src/**/*.vue"]}"#,
        );

        let files = collect(&root, root_config);
        assert_eq!(
            files
                .iter()
                .filter(|path| **path == root.join(".nuxt/types/imports.d.ts"))
                .count(),
            usize::from(owned),
            "{root_config}: {files:?}"
        );
        assert_eq!(
            declares_vue_template_ref_global(&files),
            owned,
            "{root_config}: {files:?}"
        );
    }
}

/// A wildcard before the literal `.nuxt` segment (`apps/*/.nuxt/**/*.d.ts`)
/// still selects each app's manifest, as it does for `tsc`.
#[test]
fn wildcard_prefixed_nuxt_includes_select_each_app_manifest() {
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path().canonicalize().unwrap();
    write(&root, "apps/site/.nuxt/imports.d.ts", VUE_TEMPLATE_REF);
    write(
        &root,
        "apps/site/src/form.vue",
        "<template><form /></template>\n",
    );

    let files = collect(
        &root,
        r#"{"include":["apps/*/src/**/*.vue","apps/*/.nuxt/**/*.d.ts"]}"#,
    );
    assert_eq!(
        files
            .iter()
            .filter(|path| **path == root.join("apps/site/.nuxt/imports.d.ts"))
            .count(),
        1,
        "{files:?}"
    );
    assert!(declares_vue_template_ref_global(&files), "{files:?}");
}

/// A declaration a package graph walk already read is taken from the kept
/// text, not read again: the visitor sees that text even though the file on
/// disk now says something else.
#[test]
fn the_reference_walk_takes_kept_declaration_text_instead_of_reading_again() {
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path().canonicalize().unwrap();
    write(&root, "types/kept.d.ts", "declare const onDisk: 1;\n");
    let kept = root.join("types/kept.d.ts");
    let mut contents = DeclarationContents::default();
    contents.insert(kept.clone(), VUE_TEMPLATE_REF.into());
    let mut visited = Vec::new();
    let files = super::collect_declaration_reference_graph_reading(
        std::slice::from_ref(&kept),
        contents,
        |path, content| visited.push((path.to_path_buf(), content.to_owned())),
    );
    assert_eq!(files.into_iter().collect::<Vec<_>>(), vec![kept.clone()]);
    assert_eq!(visited, vec![(kept, VUE_TEMPLATE_REF.to_owned())]);
}
