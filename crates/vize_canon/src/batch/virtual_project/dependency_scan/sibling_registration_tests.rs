//! Broad sibling groups preserve consumed revisions and complete graph products.

use super::{VirtualProject, shared_type_sources_tests::assert_whole_project};
use std::{
    fs,
    path::{Path, PathBuf},
};
use vize_carton::{FxHashMap, String, cstr};

const BEFORE: &str = "export interface Shared { sharedBefore: string }\n";
const AFTER: &str = "export interface Shared { sharedAfter: number }\n";

#[test]
fn broad_siblings_finish_before_an_irreversible_resolver_callback() {
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path().canonicalize().unwrap();
    let host = root.join("entry.ts");
    let children = children(&root, 4);
    let api = root.join("api.ts");
    fs::write(&api, BEFORE).unwrap();
    let mut imports = imports(&children);
    imports.push_str("import 'mutate-type-snapshot';\n");
    fs::write(&host, imports.as_bytes()).unwrap();
    let empty = FxHashMap::default();
    let mut expected = project(&root, &host);
    register_individually(&mut expected, &children, &empty);
    fs::write(&api, AFTER).unwrap();
    expected.register_reachable_dependencies().unwrap();

    fs::write(&api, BEFORE).unwrap();
    let mut actual = project(&root, &host);
    let mut callbacks = 0;
    actual
        .register_reachable_dependencies_with_package_resolver(
            &empty,
            &[],
            &mut |importer, specifier, _| {
                if specifier == "mutate-type-snapshot" {
                    assert_eq!(importer, host.as_path());
                    fs::write(&api, AFTER).unwrap();
                    callbacks += 1;
                }
                false
            },
        )
        .unwrap();
    assert_eq!(callbacks, 1);
    assert_eq!(fs::read_to_string(&api).unwrap(), AFTER);
    for path in &children {
        let code = &actual.find_by_original(path).unwrap().content;
        assert!(code.contains("const sharedBefore = props[\"sharedBefore\"]"));
        assert!(!code.contains("const sharedAfter = props[\"sharedAfter\"]"));
    }
    assert_whole_project(&actual, &expected);
}

#[test]
fn broad_groups_keep_overlays_lenient_failures_and_pruning() {
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path().canonicalize().unwrap();
    let host = root.join("entry.ts");
    let children = children(&root, 6);
    fs::write(root.join("api.ts"), BEFORE).unwrap();
    let mut imports = imports(&children);
    imports.push_str(
        "import Broken from './Broken.vue';\nimport Unreadable from './Unreadable.vue';\n",
    );
    fs::write(&host, imports.as_bytes()).unwrap();
    fs::write(
        root.join("Broken.vue"),
        "<script setup lang=\"ts\">const value = 1;",
    )
    .unwrap();
    fs::write(root.join("Unreadable.vue"), [0xff, 0xfe]).unwrap();
    let changed = fs::read_to_string(&children[2])
        .unwrap()
        .replace("rootOnly2", "unsavedOnly2");
    let overlays = FxHashMap::from_iter([(children[2].clone(), changed.as_str())]);
    let mut expected = project(&root, &host);
    register_individually(&mut expected, &children, &overlays);
    expected
        .register_reachable_dependencies_with_overlays(&overlays)
        .unwrap();
    let mut actual = project(&root, &host);
    actual
        .register_reachable_dependencies_with_overlays(&overlays)
        .unwrap();
    for path in [root.join("Broken.vue"), root.join("Unreadable.vue")] {
        assert!(actual.find_by_original(&path).is_none());
    }
    assert!(
        actual
            .find_by_original(&children[2])
            .unwrap()
            .content
            .contains("unsavedOnly2")
    );
    assert!(
        !fs::read_to_string(&children[2])
            .unwrap()
            .contains("unsavedOnly2")
    );
    assert_whole_project(&actual, &expected);

    fs::write(
        &host,
        "import Child0 from './Child0.vue';\nexport { Child0 };\n",
    )
    .unwrap();
    actual.register_path(&host).unwrap();
    actual
        .register_reachable_dependencies_from(std::slice::from_ref(&host))
        .unwrap();
    let mut fresh = project(&root, &host);
    fresh.register_reachable_dependencies().unwrap();
    for path in &children[1..] {
        assert!(actual.find_by_original(path).is_none());
    }
    assert_whole_project(&actual, &fresh);
}

#[test]
fn broad_groups_preserve_musea_sources_and_materialized_globals() {
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path().canonicalize().unwrap();
    let host = root.join("entry.ts");
    let mut children = children(&root, 8);
    for path in &children {
        let source = fs::read_to_string(path)
            .unwrap()
            .replace("</div>", "{{ defineArt }}</div>");
        fs::write(path, source).unwrap();
    }
    fs::write(root.join("api.ts"), BEFORE).unwrap();
    let art = root.join("Example.art.vue");
    fs::write(&art, "<template><div/></template>").unwrap();
    children.insert(4, art);
    fs::write(&host, imports(&children).as_bytes()).unwrap();
    let overlays = FxHashMap::default();
    let mut expected = project(&root, &host);
    register_individually(&mut expected, &children, &overlays);
    expected.register_reachable_dependencies().unwrap();
    let mut actual = project(&root, &host);
    actual.register_reachable_dependencies().unwrap();
    assert_whole_project(&actual, &expected);
    expected.materialize().unwrap();
    let stub_path = expected
        .virtual_root()
        .join(super::super::AUTO_IMPORT_STUBS_FILE);
    let expected_stubs = fs::read_to_string(&stub_path).unwrap();
    actual.materialize().unwrap();
    let actual_stubs = fs::read_to_string(&stub_path).unwrap();
    assert_eq!(actual_stubs, expected_stubs);
    assert!(actual_stubs.contains("declare function defineArt<"));
    assert!(actual_stubs.contains("declare function defineArtMeta("));
}

fn children(root: &Path, count: usize) -> Vec<PathBuf> {
    (0..count).map(|index| {
        let path = root.join(cstr!("Child{index}.vue"));
        let source = cstr!("<script setup lang=\"ts\">\nimport type {{ Shared }} from './api';\ntype Props = Shared & {{ rootOnly{index}: number }};\ndefineProps<Props>();\n</script>\n<template><div>{{{{ sharedBefore }}}} {{{{ rootOnly{index} }}}}</div></template>\n");
        fs::write(&path, source.as_bytes()).unwrap();
        path
    }).collect()
}

fn imports(children: &[PathBuf]) -> String {
    let mut code = String::default();
    for (index, path) in children.iter().enumerate() {
        code.push_str(&cstr!(
            "import Child{index} from './{}';\n",
            path.file_name().unwrap().to_string_lossy()
        ));
    }
    code
}

fn project(root: &Path, host: &Path) -> VirtualProject {
    let mut project = VirtualProject::new(root).unwrap();
    project.set_session_script_registration(true);
    project.register_path(host).unwrap();
    project
}

fn register_individually(
    project: &mut VirtualProject,
    paths: &[PathBuf],
    overlays: &FxHashMap<PathBuf, &str>,
) {
    for path in paths {
        if let Some(source) = overlays.get(path) {
            project.register_path_with_content(path, source).unwrap();
        } else {
            project.register_path(path).unwrap();
        }
    }
}
