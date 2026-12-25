//! Authored path-selection boundaries shared by batch and editor projections.
#![expect(clippy::disallowed_macros, reason = "fixtures use std formatting")]

use super::{resolve_dependency, resolve_dependency_with_inputs, resolve_generated_dependency};
use vize_typechecker_projector::import_syntax::AUTHORED_VUE_TS_ALIAS_SENTINEL;

#[test]
fn exact_alias_wins_over_longer_or_equal_scored_wildcards_in_either_order() {
    let root = tempfile::tempdir().unwrap();
    let exact = root.path().join("exact.ts");
    std::fs::write(&exact, "export const value = 'exact';").unwrap();
    for wildcard in ["@x*", "@*"] {
        let capture = if wildcard == "@*" { "x" } else { "" };
        std::fs::write(
            root.path().join(format!("wildcard{capture}.ts")),
            "export const value = 123;",
        )
        .unwrap();
        let mut aliases = vec![
            (wildcard.to_owned(), "wildcard*.ts".to_owned()),
            ("@x".to_owned(), "exact.ts".to_owned()),
        ];
        for _ in 0..2 {
            let (selected, inputs) =
                resolve_dependency_with_inputs("@x", root.path(), root.path(), &aliases);
            assert_eq!(selected, Some(exact.clone()));
            assert_eq!(
                inputs,
                vec![exact.clone()],
                "shadowed routes must not become dependencies"
            );
            aliases.reverse();
        }
    }
}

#[test]
fn an_exact_alias_with_missing_targets_does_not_fall_through_to_a_wildcard() {
    let root = tempfile::tempdir().unwrap();
    std::fs::write(root.path().join("wildcard.ts"), "export const value = 123;").unwrap();
    let aliases = vec![
        ("@x*".to_owned(), "wildcard*.ts".to_owned()),
        ("@x".to_owned(), "missing.ts".to_owned()),
    ];
    let (selected, inputs) =
        resolve_dependency_with_inputs("@x", root.path(), root.path(), &aliases);
    assert_eq!(selected, None);
    assert_eq!(inputs, missing_ts_inputs(root.path()));
}

/// TypeScript consults the declaration a missing `missing.ts` falls back to.
fn missing_ts_inputs(root: &std::path::Path) -> Vec<std::path::PathBuf> {
    ["missing.ts", "missing.tsx", "missing.d.ts"]
        .map(|name| root.join(name))
        .into()
}

#[test]
fn the_longest_matching_wildcard_is_selected_before_any_file_probes() {
    let root = tempfile::tempdir().unwrap();
    std::fs::write(root.path().join("genericx.ts"), "export const value = 123;").unwrap();
    let aliases = vec![
        ("@*".to_owned(), "generic*.ts".to_owned()),
        ("@x*".to_owned(), "missing*.ts".to_owned()),
    ];
    let (selected, inputs) =
        resolve_dependency_with_inputs("@x", root.path(), root.path(), &aliases);
    assert_eq!(selected, None);
    assert_eq!(inputs, missing_ts_inputs(root.path()));
}

#[test]
fn target_fallback_stays_inside_the_selected_exact_or_wildcard_pattern() {
    let root = tempfile::tempdir().unwrap();
    let expected = root.path().join("selected.ts");
    std::fs::write(&expected, "export const value = 'selected';").unwrap();
    std::fs::write(root.path().join("decoy.ts"), "export const value = 123;").unwrap();
    for pattern in ["@x", "@x*"] {
        let targets = if pattern.contains('*') {
            ["missing*.ts", "selected*.ts"]
        } else {
            ["missing.ts", "selected.ts"]
        };
        let aliases = vec![
            ("@*".to_owned(), "decoy*.ts".to_owned()),
            (pattern.to_owned(), targets[0].to_owned()),
            (pattern.to_owned(), targets[1].to_owned()),
        ];
        let (selected, inputs) =
            resolve_dependency_with_inputs("@x", root.path(), root.path(), &aliases);
        assert_eq!(selected, Some(expected.clone()));
        let mut consulted = missing_ts_inputs(root.path());
        consulted.push(expected.clone());
        assert_eq!(inputs, consulted);
    }
}

#[test]
fn equal_wildcard_prefixes_retain_the_incoming_pattern_order() {
    let root = tempfile::tempdir().unwrap();
    let first = root.path().join("firsty.ts");
    let second = root.path().join("second.ts");
    for file in [&first, &second] {
        std::fs::write(file, "export {};").unwrap();
    }
    let mut aliases = vec![
        ("@x*".to_owned(), "first*.ts".to_owned()),
        ("@x*y".to_owned(), "second*.ts".to_owned()),
    ];
    assert_eq!(
        resolve_dependency("@xy", root.path(), root.path(), &aliases),
        Some(first)
    );
    aliases.reverse();
    assert_eq!(
        resolve_dependency("@xy", root.path(), root.path(), &aliases),
        Some(second)
    );
}

/// #11496: TypeScript substitutes a declaration for a missing TypeScript file
/// and appends its extensions to a `.vue` without an SFC.
#[test]
fn missing_typescript_and_vue_targets_resolve_like_typescript() {
    let root = tempfile::tempdir().unwrap();
    let dir = root.path();
    for name in [
        "types.d.ts",
        "view.d.ts",
        "module.d.mts",
        "common.d.cts",
        "both.tsx",
        "both.d.ts",
        "Foo.vue.d.ts",
        "Sfc.vue",
        "Sfc.vue.d.ts",
    ] {
        std::fs::write(dir.join(name), "export {};").unwrap();
    }
    for (specifier, expected) in [
        ("./types.ts", Some("types.d.ts")),
        ("./view.tsx", Some("view.d.ts")),
        ("./module.mts", Some("module.d.mts")),
        ("./common.cts", Some("common.d.cts")),
        ("./both.ts", Some("both.tsx")),
        ("./Foo.vue", Some("Foo.vue.d.ts")),
        ("./Foo.vue.ts", Some("Foo.vue.d.ts")),
        ("./Sfc.vue", Some("Sfc.vue")),
        ("./Sfc.vue.ts", Some("Sfc.vue.d.ts")),
        ("./Missing.vue", None),
        ("./missing.ts", None),
    ] {
        assert_eq!(
            resolve_dependency(specifier, dir, dir, &[]),
            expected.map(|name| dir.join(name)),
            "{specifier}"
        );
    }
    assert_eq!(
        resolve_generated_dependency("./Sfc.vue.ts", dir, dir, &[]),
        Some(dir.join("Sfc.vue")),
    );
    let authored_alias = format!("./Sfc.vue.ts{AUTHORED_VUE_TS_ALIAS_SENTINEL}");
    assert_eq!(
        resolve_generated_dependency(&authored_alias, dir, dir, &[]),
        Some(dir.join("Sfc.vue.d.ts")),
    );
}

#[test]
fn installed_vue_components_prefer_their_published_declarations() {
    let root = tempfile::tempdir().unwrap();
    let package = root
        .path()
        .join("node_modules/@nuxt/ui/dist/runtime/components");
    std::fs::create_dir_all(&package).unwrap();
    let component = package.join("SelectMenu.vue");
    let declaration = package.join("SelectMenu.vue.d.ts");
    std::fs::write(&component, "<template><div /></template>").unwrap();
    let resolve = || resolve_dependency_with_inputs("./SelectMenu.vue", &package, root.path(), &[]);

    let (selected, inputs) = resolve();
    assert_eq!(selected.as_ref(), Some(&component));
    assert_eq!(inputs, vec![component.clone(), declaration.clone()]);

    std::fs::write(
        &declaration,
        "export interface SelectMenuItem { id: string }",
    )
    .unwrap();
    assert_eq!(resolve().0, Some(declaration));
}

#[cfg(unix)]
#[test]
fn linked_workspace_components_keep_their_source_projection() {
    let root = tempfile::tempdir().unwrap();
    let workspace = root.path().join("ui");
    let modules = root.path().join("node_modules");
    std::fs::create_dir(&workspace).unwrap();
    std::fs::create_dir(&modules).unwrap();
    std::fs::write(workspace.join("Panel.vue"), "<template><div /></template>").unwrap();
    std::fs::write(workspace.join("Panel.vue.d.ts"), "export {};").unwrap();
    let linked = modules.join("ui");
    std::os::unix::fs::symlink(&workspace, &linked).unwrap();
    assert_eq!(
        resolve_dependency("./Panel.vue", &linked, root.path(), &[]),
        Some(linked.join("Panel.vue"))
    );
}
