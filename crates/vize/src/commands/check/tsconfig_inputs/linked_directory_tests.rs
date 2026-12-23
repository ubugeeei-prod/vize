use std::fs;
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};

use super::{TsconfigInputCache, collect_default_check_files};

fn selected(root: &Path, config: &str) -> Vec<PathBuf> {
    let path = root.join("tsconfig.json");
    fs::write(&path, config).unwrap();
    collect_default_check_files(root, Some(&path), false, &mut TsconfigInputCache::default())
}

#[test]
fn configured_walk_keeps_the_first_eligible_link_once_and_preserves_its_spelling() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    for directory in ["src", "shared", ".git/notes"] {
        fs::create_dir_all(root.join(directory)).unwrap();
    }
    fs::write(root.join("src/main.ts"), "export const ok = true;").unwrap();
    fs::write(
        root.join("shared/count.ts"),
        "export const count: number = 'one';",
    )
    .unwrap();
    fs::write(root.join(".git/notes/private.ts"), "export {};").unwrap();
    // Create aliases out of order. A parent cycle and a broken link are not inputs.
    symlink("../shared", root.join("src/z")).unwrap();
    symlink("../shared", root.join("src/a")).unwrap();
    symlink("..", root.join("src/parent")).unwrap();
    symlink("../missing", root.join("src/broken")).unwrap();
    symlink("../.git/notes", root.join("src/git")).unwrap();

    assert_eq!(
        selected(&root, r#"{"include":["src"]}"#),
        [root.join("src/a/count.ts"), root.join("src/main.ts")]
    );
    assert_eq!(
        selected(&root, r#"{"include":["src/z/**/*.ts"]}"#),
        [root.join("src/z/count.ts")]
    );
    assert_eq!(
        selected(&root, r#"{"include":["src"],"exclude":["src/a"]}"#),
        [root.join("src/main.ts")]
    );
}

#[test]
fn configured_walk_does_not_add_an_external_tree_via_a_link() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    let project = root.join("project");
    fs::create_dir_all(project.join("src")).unwrap();
    fs::create_dir(root.join("outside")).unwrap();
    fs::write(project.join("src/main.ts"), "export {};").unwrap();
    fs::write(root.join("outside/secret.ts"), "export {};").unwrap();
    symlink("../../outside", project.join("src/link")).unwrap();

    assert_eq!(
        selected(&project, r#"{"include":["src"]}"#),
        [project.join("src/main.ts")]
    );
    assert_eq!(
        selected(&project, r#"{"include":["src","../outside"]}"#),
        [root.join("outside/secret.ts"), project.join("src/main.ts")]
    );
}

#[test]
fn directory_exclude_does_not_claim_the_physical_target() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    fs::create_dir_all(root.join("src/z")).unwrap();
    fs::write(root.join("src/z/count.ts"), "export {};").unwrap();
    symlink("z", root.join("src/a")).unwrap();

    assert_eq!(
        selected(&root, r#"{"include":["src"],"exclude":["src/a/**"]}"#),
        [root.join("src/z/count.ts")]
    );
    assert!(selected(&root, r#"{"include":["src"],"exclude":["src/a"]}"#).is_empty());
}

#[test]
fn explicitly_selected_hidden_target_uses_the_first_spelling_only() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    fs::create_dir(root.join(".nuxt")).unwrap();
    fs::write(root.join(".nuxt/entry.ts"), "export {};").unwrap();
    fs::write(root.join(".nuxt/types.d.ts"), "export {};").unwrap();
    symlink(".nuxt", root.join("alias")).unwrap();

    assert_eq!(
        selected(&root, r#"{"include":["**/*.ts",".nuxt/**/*.ts"]}"#),
        [root.join(".nuxt/entry.ts")]
    );
    assert_eq!(
        selected(&root, r#"{"include":["**/*.ts"]}"#),
        [root.join("alias/entry.ts"), root.join("alias/types.d.ts")]
    );
}

#[test]
fn a_linked_hidden_child_requires_an_explicit_include() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    for directory in ["apps", "shared/.storybook", "shared/.private"] {
        fs::create_dir_all(root.join(directory)).unwrap();
    }
    fs::write(root.join("shared/.storybook/App.vue"), "<template />").unwrap();
    fs::write(root.join("shared/.private/Other.vue"), "<template />").unwrap();
    symlink("../shared", root.join("apps/site")).unwrap();

    assert_eq!(
        selected(&root, r#"{"include":["apps/*/.storybook/**/*.vue"]}"#),
        [root.join("apps/site/.storybook/App.vue")]
    );
    assert!(selected(&root, r#"{"include":["apps/**/*.vue"]}"#).is_empty());
}

#[test]
fn any_matches_full_configured_membership_when_a_link_claims_the_only_input() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    fs::create_dir_all(root.join("src/z")).unwrap();
    fs::write(root.join("src/z/count.ts"), "export {};").unwrap();
    symlink("z", root.join("src/a")).unwrap();
    let config = root.join("tsconfig.json");
    assert!(selected(&root, r#"{"include":["src"],"exclude":["src/a/count.ts"]}"#).is_empty());
    assert!(!super::tsconfig_selects_any_input(
        &root,
        &config,
        false,
        None,
        &mut TsconfigInputCache::default()
    ));
}

#[test]
fn linked_walk_preserves_explicit_hidden_files_and_generated_root_policies() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    for directory in ["src", "shared", ".storybook", "target/.storybook"] {
        fs::create_dir_all(root.join(directory)).unwrap();
    }
    fs::write(root.join(".storybook/.config.ts"), "export {};").unwrap();
    fs::write(root.join("target/.storybook/App.vue"), "<template />").unwrap();
    symlink("../shared", root.join("src/link")).unwrap();
    assert_eq!(
        selected(
            &root,
            r#"{"include":["src",".storybook/.config.ts","target/.storybook/**/*.vue"]}"#
        ),
        [
            root.join(".storybook/.config.ts"),
            root.join("target/.storybook/App.vue")
        ]
    );
}

#[test]
fn overlapping_explicit_include_roots_keep_one_physical_input() {
    let temp = tempfile::tempdir().unwrap();
    let workspace = temp.path().canonicalize().unwrap();
    let root = workspace.join("project");
    fs::create_dir_all(root.join("src")).unwrap();
    fs::write(root.join("src/count.ts"), "export {};").unwrap();
    symlink("project", workspace.join("a")).unwrap();
    assert_eq!(
        selected(&root, r#"{"include":["src","../**/*.ts"]}"#),
        [root.join("src/count.ts")]
    );
}

#[test]
fn a_linked_hidden_include_keeps_declarations_available_to_ambient_collection() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    fs::create_dir(root.join("apps")).unwrap();
    fs::create_dir_all(root.join("shared/.storybook")).unwrap();
    fs::write(root.join("shared/.storybook/App.vue"), "<template />").unwrap();
    fs::write(
        root.join("shared/.storybook/globals.d.ts"),
        "declare const linkedGlobal: string;",
    )
    .unwrap();
    symlink("../shared", root.join("apps/site")).unwrap();
    let config = root.join("tsconfig.json");
    assert_eq!(
        selected(&root, r#"{"include":["apps/*/.storybook/**/*"]}"#),
        [root.join("apps/site/.storybook/App.vue")]
    );
    for shared in [None, Some(&super::ProgramInputWalk::default())] {
        let mut files = Vec::new();
        super::collect_default_check_files_for_tsconfig(
            &root,
            &config,
            super::ProgramInputOptions {
                include_hidden_tsconfig_roots: true,
                include_jsx: false,
                selection: super::InputSelection::Declarations,
                include_walk: shared,
            },
            &mut TsconfigInputCache::default(),
            &mut files,
            &mut Default::default(),
        );
        assert_eq!(files, [root.join("apps/site/.storybook/globals.d.ts")]);
    }
}

#[test]
fn a_complete_directory_pattern_claims_the_physical_directory() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    for directory in ["src", "shared"] {
        fs::create_dir(root.join(directory)).unwrap();
    }
    fs::write(root.join("shared/count.ts"), "export {};").unwrap();
    symlink("../shared", root.join("src/a")).unwrap();
    symlink("../shared", root.join("src/b")).unwrap();
    // "src/*" selects no descendant of a, but TypeScript visits a before b.
    assert!(selected(&root, r#"{"include":["src/*","src/b/**/*.ts"]}"#).is_empty());
    assert_eq!(
        selected(&root, r#"{"include":["src/b/**/*.ts"]}"#),
        [root.join("src/b/count.ts")]
    );
}

#[test]
fn a_linked_walk_preserves_distinct_file_symlinks_and_declaration_names() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    for directory in ["src/a", "src/z", "shared"] {
        fs::create_dir_all(root.join(directory)).unwrap();
    }
    fs::write(root.join("src/z/count.ts"), "export {};").unwrap();
    symlink("../z/count.ts", root.join("src/a/count.ts")).unwrap();
    symlink("z/count.ts", root.join("src/env.d.ts")).unwrap();
    symlink("../shared", root.join("src/link")).unwrap();
    let config = root.join("tsconfig.json");
    let expected = [
        root.join("src/a/count.ts"),
        root.join("src/env.d.ts"),
        root.join("src/z/count.ts"),
    ];
    assert_eq!(selected(&root, r#"{"include":["src"]}"#), expected);
    let walk = super::ProgramInputWalk::default();
    assert_eq!(super::collect_program_inputs(&config, &walk), expected);
    let mut files = Vec::new();
    super::collect_default_check_files_for_tsconfig(
        &root,
        &config,
        super::ProgramInputOptions {
            include_hidden_tsconfig_roots: false,
            include_jsx: false,
            selection: super::InputSelection::Declarations,
            include_walk: Some(&walk),
        },
        &mut TsconfigInputCache::default(),
        &mut files,
        &mut Default::default(),
    );
    assert_eq!(files, [root.join("src/env.d.ts")]);
}

#[test]
fn overlapping_include_roots_keep_claims_even_for_excluded_files() {
    let temp = tempfile::tempdir().unwrap();
    let workspace = temp.path().canonicalize().unwrap();
    let root = workspace.join("project");
    fs::create_dir_all(root.join("src")).unwrap();
    fs::write(root.join("src/count.ts"), "export {};").unwrap();
    symlink("project", workspace.join("a")).unwrap();
    let config = root.join("tsconfig.json");
    assert!(
        selected(
            &root,
            r#"{"include":["src","../**/*.ts"],"exclude":["src/count.ts"]}"#
        )
        .is_empty()
    );
    assert!(!super::tsconfig_selects_any_input(
        &root,
        &config,
        false,
        None,
        &mut TsconfigInputCache::default()
    ));
}

#[test]
fn hidden_root_fallback_does_not_append_the_linked_entry_again() {
    let temp = tempfile::tempdir().unwrap();
    let workspace = temp.path().canonicalize().unwrap();
    let root = workspace.join("project");
    fs::create_dir(&root).unwrap();
    fs::create_dir_all(workspace.join("shared/.storybook")).unwrap();
    fs::write(workspace.join("shared/.storybook/count.ts"), "export {};").unwrap();
    symlink("shared", workspace.join("a")).unwrap();
    assert_eq!(
        selected(&root, r#"{"include":["../**/.storybook/**/*.ts"]}"#),
        [workspace.join("a/.storybook/count.ts")]
    );
}

#[test]
fn overlapping_extra_roots_claim_directories_in_parent_first_order() {
    let temp = tempfile::tempdir().unwrap();
    let workspace = temp.path().canonicalize().unwrap();
    let root = workspace.join("project");
    fs::create_dir(&root).unwrap();
    fs::create_dir_all(workspace.join("nested/shared")).unwrap();
    fs::write(workspace.join("nested/shared/count.ts"), "export {};").unwrap();
    symlink("shared", workspace.join("nested/b")).unwrap();
    symlink("nested/shared", workspace.join("a")).unwrap();
    for config in [
        r#"{"include":["../nested","../**/*.ts"],"exclude":["../a/count.ts","../nested/shared/count.ts"]}"#,
        r#"{"include":["../**/*.ts","../nested"],"exclude":["../a/count.ts","../nested/shared/count.ts"]}"#,
    ] {
        assert!(selected(&root, config).is_empty());
    }
}

#[test]
fn hidden_fallback_reconciles_links_it_discovers_itself() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    fs::create_dir_all(root.join(".storybook/z")).unwrap();
    fs::write(root.join(".storybook/z/count.ts"), "export {};").unwrap();
    symlink("z", root.join(".storybook/a")).unwrap();
    assert_eq!(
        selected(
            &root,
            r#"{"include":[".storybook/**/*.ts",".storybook/z/**/*.ts"]}"#
        ),
        [root.join(".storybook/a/count.ts")]
    );
}

#[test]
fn explicit_files_and_linked_includes_do_not_repeat_one_directory_entry() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    fs::create_dir(root.join("src")).unwrap();
    fs::create_dir(root.join("shared")).unwrap();
    fs::write(root.join("shared/count.ts"), "export {};").unwrap();
    symlink("../shared", root.join("src/a")).unwrap();
    assert_eq!(
        selected(&root, r#"{"files":["src/a/count.ts"],"include":["src"]}"#),
        [root.join("shared/count.ts")]
    );
}

#[test]
fn empty_linked_hidden_fallback_keeps_its_directory_claims() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    fs::create_dir_all(root.join(".storybook/z/shared")).unwrap();
    fs::write(root.join(".storybook/z/shared/count.ts"), "export {};").unwrap();
    symlink("z", root.join(".storybook/a")).unwrap();
    symlink("shared", root.join(".storybook/z/b")).unwrap();
    for config in [
        r#"{"include":[".storybook/**/*.ts",".storybook/z/**/*.ts"],"exclude":[".storybook/a/**/*.ts",".storybook/z/shared/count.ts"]}"#,
        r#"{"include":[".storybook/z/**/*.ts",".storybook/**/*.ts"],"exclude":[".storybook/a/**/*.ts",".storybook/z/shared/count.ts"]}"#,
    ] {
        assert!(selected(&root, config).is_empty());
    }
}

#[test]
fn ambient_collection_does_not_reopen_a_hidden_root_claimed_by_an_alias() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    fs::create_dir_all(root.join("z/.storybook/shared")).unwrap();
    fs::write(
        root.join("z/.storybook/shared/globals.d.ts"),
        "declare const fixtureGlobal: string;",
    )
    .unwrap();
    symlink("z", root.join("a")).unwrap();
    symlink("shared", root.join("z/.storybook/b")).unwrap();
    let config = root.join("tsconfig.json");
    fs::write(
        &config,
        r#"{"include":["**/*.ts","z/.storybook/**/*.ts"],"exclude":["z/.storybook/shared/globals.d.ts"]}"#,
    )
    .unwrap();
    for shared in [None, Some(&super::ProgramInputWalk::default())] {
        let mut files = Vec::new();
        super::collect_default_check_files_for_tsconfig(
            &root,
            &config,
            super::ProgramInputOptions {
                include_hidden_tsconfig_roots: true,
                include_jsx: false,
                selection: super::InputSelection::Declarations,
                include_walk: shared,
            },
            &mut TsconfigInputCache::default(),
            &mut files,
            &mut Default::default(),
        );
        assert!(files.is_empty());
    }
}

#[test]
fn overlapping_configured_roots_do_not_reopen_unselected_descendants() {
    let temp = tempfile::tempdir().unwrap();
    let workspace = temp.path().canonicalize().unwrap();
    let root = workspace.join("project");
    fs::create_dir(&root).unwrap();
    fs::create_dir_all(workspace.join("shared/nested/z")).unwrap();
    fs::write(workspace.join("shared/nested/z/count.ts"), "export {};").unwrap();
    symlink("shared", workspace.join("a")).unwrap();
    symlink("z", workspace.join("shared/nested/b")).unwrap();
    for config in [
        r#"{"include":["../*","../shared/nested/**/*.ts"],"exclude":["../shared/nested/z/count.ts"]}"#,
        r#"{"include":["../shared/nested/**/*.ts","../*"],"exclude":["../shared/nested/z/count.ts"]}"#,
    ] {
        assert!(selected(&root, config).is_empty());
    }
}

#[test]
fn configured_linked_root_does_not_repeat_hidden_fallback() {
    let temp = tempfile::tempdir().unwrap();
    let workspace = temp.path().canonicalize().unwrap();
    let root = workspace.join("project");
    fs::create_dir(&root).unwrap();
    fs::create_dir_all(workspace.join("shared/.storybook/z")).unwrap();
    fs::write(workspace.join("shared/.storybook/z/count.ts"), "export {};").unwrap();
    symlink("shared", workspace.join("a")).unwrap();
    symlink("z", workspace.join("shared/.storybook/b")).unwrap();
    let config = r#"{"include":["../**/.storybook/**/*.ts"],"exclude":["../a/.storybook/**/*.ts","../shared/.storybook/z/count.ts"]}"#;
    assert!(selected(&root, config).is_empty());
}

#[test]
fn linked_hidden_fallback_does_not_reopen_nested_include_roots() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    fs::create_dir_all(root.join(".storybook/z/nested/z")).unwrap();
    fs::write(root.join(".storybook/z/nested/z/count.ts"), "export {};").unwrap();
    symlink("z", root.join(".storybook/a")).unwrap();
    symlink("z", root.join(".storybook/z/nested/b")).unwrap();
    for config in [
        r#"{"include":[".storybook/*",".storybook/z/nested/**/*.ts"],"exclude":[".storybook/z/nested/z/count.ts"]}"#,
        r#"{"include":[".storybook/z/nested/**/*.ts",".storybook/*"],"exclude":[".storybook/z/nested/z/count.ts"]}"#,
    ] {
        assert!(selected(&root, config).is_empty());
    }
}

#[test]
fn linked_source_uses_the_config_that_selected_its_authored_path() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    fs::create_dir(root.join("shared")).unwrap();
    fs::create_dir(root.join("src")).unwrap();
    fs::write(
        root.join("tsconfig.json"),
        r#"{"include":["src","globals.d.ts"],"references":[{"path":"./shared"}]}"#,
    )
    .unwrap();
    fs::write(root.join("shared/tsconfig.json"), r#"{"include":["*.ts"]}"#).unwrap();
    fs::write(
        root.join("shared/count.ts"),
        "export const count = rootGlobal;",
    )
    .unwrap();
    fs::write(
        root.join("globals.d.ts"),
        "declare const rootGlobal: number;",
    )
    .unwrap();
    symlink("../shared", root.join("src/a")).unwrap();
    let owner = |file: PathBuf| {
        super::resolve_tsconfig_for_files(
            Some(&root.join("tsconfig.json")),
            &[file],
            false,
            &mut TsconfigInputCache::default(),
        )
        .unwrap()
    };

    assert_eq!(
        owner(root.join("src/a/count.ts")),
        root.join("tsconfig.json")
    );
    assert_eq!(
        owner(root.join("shared/count.ts")),
        root.join("shared/tsconfig.json")
    );
}

mod replay;
