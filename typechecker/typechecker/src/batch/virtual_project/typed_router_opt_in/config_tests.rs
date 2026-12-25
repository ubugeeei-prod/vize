#![expect(
    clippy::disallowed_types,
    reason = "configuration fixtures use std strings"
)]

use super::*;
use std::fs;
use tempfile::TempDir;
use vize_carton::cstr;
use vize_typechecker_projector::typed_router::file_literal;

fn fixture_project(config: &str) -> (TempDir, VirtualProject) {
    let root = TempDir::new().unwrap();
    fs::write(root.path().join("tsconfig.json"), config).unwrap();
    let mut project = VirtualProject::new(root.path()).unwrap();
    project.set_tsconfig_path(Some(root.path().join("tsconfig.json")));
    (root, project)
}

#[test]
fn only_explicit_known_plugin_enables_typed_pages() {
    for config in [
        "{}",
        r#"{"vueCompilerOptions":{"plugins":[]}}"#,
        r#"{"vueCompilerOptions":{"plugins":["other-plugin"]}}"#,
        r#"{"vueCompilerOptions":{"plugins":["vue-router/volar/sfc-route-blocks"]}}"#,
        r#"{"vueCompilerOptions":{"plugins":[["vue-router/volar/sfc-typed-router",{}]]}}"#,
        r#"{"vueCompilerOptions":{"plugins":[{"name":"vue-router/volar/sfc-typed-router","options":{"rootDir":7}}]}}"#,
    ] {
        let (_root, project) = fixture_project(config);
        assert!(project.typed_router.root.is_none(), "{config}");
    }
    let (_root, project) = fixture_project(
        r#"{"vueCompilerOptions":{"plugins":["vue-router/volar/sfc-typed-router"]}}"#,
    );
    assert_eq!(
        project.typed_router.root.as_ref(),
        Some(&project.project_root)
    );
}

#[test]
fn admitted_snapshot_uses_the_same_typed_router_opt_in_and_keeps_its_revision() {
    for (config, enabled) in [
        ("{}", false),
        (
            r#"{"vueCompilerOptions":{"plugins":["other-plugin"]}}"#,
            false,
        ),
        (
            r#"{"vueCompilerOptions":{"plugins":["vue-router/volar/sfc-typed-router"]}}"#,
            true,
        ),
        (
            r#"{"compilerOptions":{"rootDir":"src"},"vueCompilerOptions":{"plugins":[{"name":"vue-router/volar/sfc-typed-router","options":{"rootDir":"pages"}}]}}"#,
            true,
        ),
        (
            r#"{"vueCompilerOptions":{"plugins":[{"name":"vue-router/volar/sfc-typed-router","options":{"rootDir":7}}]}}"#,
            false,
        ),
        (
            r#"{"compilerOptions":{"rootDir":7},"vueCompilerOptions":{"plugins":["vue-router/volar/sfc-typed-router"]}}"#,
            false,
        ),
    ] {
        let (root, project) = fixture_project(config);
        let config_path = root.path().join("tsconfig.json");
        let admitted =
            crate::CompilerConfigurationSnapshot::capture(root.path(), Some(&config_path)).unwrap();
        assert_eq!(project.typed_router.root.is_some(), enabled, "{config}");
        assert_eq!(admitted.typed_router_enabled(), enabled, "{config}");
        assert_eq!(
            admitted.typed_router_root(),
            project.typed_router.root.as_deref()
        );
        // Hint requests read the admitted value even if the live file becomes
        // malformed or disappears. Only a newly admitted owner can replace it.
        fs::write(&config_path, "{").unwrap();
        for _ in 0..8 {
            assert_eq!(admitted.typed_router_enabled(), enabled);
        }
        fs::remove_file(&config_path).unwrap();
        assert_eq!(admitted.typed_router_enabled(), enabled);
    }
}

#[test]
fn inferred_snapshot_has_no_router_opt_in_or_root() {
    let root = tempfile::tempdir().unwrap();
    let inferred = crate::CompilerConfigurationSnapshot::capture(root.path(), None).unwrap();
    assert!(!inferred.typed_router_enabled());
    assert_eq!(inferred.typed_router_root(), None);
}

#[test]
fn snapshot_follows_inherited_replacement_and_does_not_mutate_previous_authority() {
    let (root, _) = fixture_project(r#"{"extends":"./base.json"}"#);
    fs::write(
        root.path().join("base.json"),
        r#"{"vueCompilerOptions":{"plugins":["vue-router/volar/sfc-typed-router"]}}"#,
    )
    .unwrap();
    let config = root.path().join("tsconfig.json");
    let enabled =
        crate::CompilerConfigurationSnapshot::capture(root.path(), Some(&config)).unwrap();
    assert!(enabled.typed_router_enabled());
    fs::write(
        &config,
        r#"{"extends":"./base.json","vueCompilerOptions":{"plugins":[]}}"#,
    )
    .unwrap();
    let disabled =
        crate::CompilerConfigurationSnapshot::capture(root.path(), Some(&config)).unwrap();
    assert!(!disabled.typed_router_enabled());
    assert!(enabled.typed_router_enabled());
    assert!(!enabled.same_authority(&disabled));
}

#[test]
fn plugin_root_overrides_effective_compiler_root() {
    let (_root, project) = fixture_project(
        r#"{"compilerOptions":{"rootDir":"src"},"vueCompilerOptions":{"plugins":[{"name":"vue-router/volar/sfc-typed-router","options":{"rootDir":"pages"}}]}}"#,
    );
    assert_eq!(
        project.typed_router.root,
        Some(project.project_root.join("pages"))
    );
    let (_root, project) = fixture_project(
        r#"{"compilerOptions":{"rootDir":"src"},"vueCompilerOptions":{"plugins":["vue-router/volar/sfc-typed-router"]}}"#,
    );
    assert_eq!(
        project.typed_router.root,
        Some(project.project_root.join("src"))
    );
}

#[test]
fn extends_plugins_follow_replacement_and_clear_rules() {
    let (root, mut project) = fixture_project(r#"{"extends":"./base.json"}"#);
    fs::write(
        root.path().join("base.json"),
        r#"{"compilerOptions":{"rootDir":"src"},"vueCompilerOptions":{"plugins":["vue-router/volar/sfc-typed-router"]}}"#,
    ).unwrap();
    project.refresh_compiler_configuration();
    assert_eq!(
        project.typed_router.root,
        Some(project.project_root.join("src"))
    );
    fs::write(
        root.path().join("tsconfig.json"),
        r#"{"extends":"./base.json","vueCompilerOptions":{"plugins":[]}}"#,
    )
    .unwrap();
    project.refresh_compiler_configuration();
    assert!(project.typed_router.root.is_none());
}

#[test]
fn file_identity_is_relative_and_literal_safe_without_route_name_guessing() {
    let root = TempDir::new().unwrap();
    let path = root.path().join("src/pages/users/[id=int].vue");
    assert_eq!(
        file_literal(root.path(), &path).unwrap(),
        "\"src/pages/users/[id=int].vue\""
    );
    let escaped = root.path().join("src/pages/a'\"\n\u{2028}.vue");
    let literal = file_literal(root.path(), &escaped).unwrap();
    assert_eq!(
        serde_json::from_str::<std::string::String>(&literal).unwrap(),
        "src/pages/a'\"\n\u{2028}.vue"
    );
    assert!(literal.contains("\\u2028"));
    assert_eq!(
        file_literal(
            &root.path().join("src/pages"),
            &root.path().join("components/Outside.vue")
        )
        .unwrap(),
        "\"../../components/Outside.vue\""
    );
    assert!(file_literal(Path::new("relative"), &path).is_none());
}

/// A root and a page that reach one directory through different symlinks
/// name the page as the physical tree does, in either direction. A file that
/// is physically outside the root keeps its lexical name.
#[cfg(unix)]
#[test]
fn file_identity_is_symlink_insensitive() {
    let directory = TempDir::new().unwrap();
    let base = vize_shared_lib::path::canonicalize_non_verbatim(directory.path());
    let real = base.join("real");
    let link = base.join("link");
    fs::create_dir_all(real.join("src/pages/users")).unwrap();
    fs::create_dir_all(base.join("outside")).unwrap();
    std::os::unix::fs::symlink(&real, &link).unwrap();
    let page = "src/pages/users/[id].vue";
    for (root, path) in [
        (&real, link.join(page)),
        (&link, real.join(page)),
        (&link, link.join(page)),
    ] {
        assert_eq!(
            file_literal(root, &path).unwrap(),
            "\"src/pages/users/[id].vue\"",
            "{} {}",
            root.display(),
            path.display()
        );
    }
    assert_eq!(
        file_literal(&link, &base.join("outside/Outside.vue")).unwrap(),
        "\"../outside/Outside.vue\""
    );
}

#[test]
fn registered_import_need_is_exact_and_removed_on_replacement_or_delete() {
    let (_root, mut project) = fixture_project(
        r#"{"vueCompilerOptions":{"plugins":["vue-router/volar/sfc-typed-router"]}}"#,
    );
    let path = project.project_root.join("src/pages/users/[id=int].vue");
    project.register_vue_file(&path, "<script setup lang=\"ts\">import { useRoute } from 'vue-router'; const route = useRoute(); void route;</script>").unwrap();
    assert!(project.has_typed_router_imports());
    assert_eq!(project.typed_router.import_files.len(), 1);
    project
        .register_vue_file(
            &path,
            "<script setup lang=\"ts\">const value = 1; void value;</script>",
        )
        .unwrap();
    assert!(!project.has_typed_router_imports());
    project
        .register_vue_file(&path, "<template>{{ $route.params.id }}</template>")
        .unwrap();
    assert!(project.has_typed_router_imports());
    let file = project
        .virtual_files_sorted()
        .into_iter()
        .find(|file| file.original_path == path)
        .unwrap();
    assert!(
        file.content
            .contains("ReturnType<typeof import('vue-router').useRoute<")
    );
    assert!(!file.content.contains("const $route: __Global<'$route'"));
    project.remove_registered_source(&path);
    assert!(!project.has_typed_router_imports());
}

#[test]
fn normalized_typescript_before_route_call_keeps_page_specialization() {
    let source = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/page-route-normalization-11776/Probe.vue.txt"
    ));
    let config = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/page-route-normalization-11776/tsconfig.json.txt"
    ));
    for identifier in ["useRoute", r"useR\u006fute"] {
        for newline in ["\n", "\r\n"] {
            let (_root, mut project) = fixture_project(config);
            let path = project.project_root.join("Probe.vue");
            let source = source
                .replace("useRoute", identifier)
                .replace('\n', newline);
            project.register_vue_file(&path, &source).unwrap();
            let file = project.find_by_original(&path).unwrap();
            let normalized = file
                .content
                .lines()
                .map(str::trim)
                .find(|line| line.starts_with("const identity = "))
                .unwrap();
            assert_eq!(
                normalized,
                format!(
                    "const identity = <T,>(value: T) => value; const asserted = <number>1; const route = {identifier}<import('vue-router/auto-routes')._RouteNamesForFilePath<\"Probe.vue\">>(); const typedId: number = route.params.userId;"
                ),
                "the complete normalized statement retains the configured route call",
            );
            let generated = file.content.find("const typedId").unwrap() + "const ".len();
            let authored = source.find("const typedId").unwrap() + "const ".len();
            for delta in [0, "typedId".len()] {
                assert_eq!(
                    file.source_map
                        .get_original_position((generated + delta) as u32)
                        .unwrap()
                        .0,
                    (authored + delta) as u32,
                    "following diagnostic endpoints keep their authored bytes",
                );
            }
        }
    }
}

#[test]
fn disabled_and_configured_but_unused_files_remain_byte_exact() {
    let (_left_root, mut left) = fixture_project("{}");
    let (_right_root, mut right) = fixture_project(
        r#"{"vueCompilerOptions":{"plugins":["vue-router/volar/sfc-typed-router"]}}"#,
    );
    let path = left.project_root.join("src/components/Unrelated.vue");
    let source =
        "<script setup lang=\"ts\">const count = 1;</script><template>{{ count }}</template>";
    left.register_vue_file(&path, source).unwrap();
    // Unused plugin configuration introduces no filename or route-helper bytes.
    let right_path = right.project_root.join("src/components/Unrelated.vue");
    right.register_vue_file(&right_path, source).unwrap();
    let l = left.virtual_files_sorted()[0].content.as_str();
    let r = right.virtual_files_sorted()[0].content.as_str();
    assert_eq!(l, r);
    assert!(!left.has_typed_router_imports() && !right.has_typed_router_imports());
}

#[test]
fn multiline_page_macro_keeps_generated_body_and_exact_diagnostic_anchors() {
    let (_disabled_root, mut disabled) = fixture_project("{}");
    let (_enabled_root, mut enabled) = fixture_project(
        r#"{"vueCompilerOptions":{"plugins":["vue-router/volar/sfc-typed-router"]}}"#,
    );
    let relative = "src/pages/users/[id=int].vue";
    let disabled_path = disabled.project_root.join(relative);
    let enabled_path = enabled.project_root.join(relative);
    let source = "<script setup lang=\"ts\">\n// 日本 😀\ndefinePage({\n  params: {\n    path: { unknownId: 'int' },\n  },\n});\nconst after = 1;\n</script>";
    disabled.register_vue_file(&disabled_path, source).unwrap();
    enabled.register_vue_file(&enabled_path, source).unwrap();
    let baseline = disabled.find_by_original(&disabled_path).unwrap();
    let generated = enabled.find_by_original(&enabled_path).unwrap();
    let literal = file_literal(&enabled.project_root, &enabled_path).unwrap();
    let header = cstr!("definePage<{literal}>(");
    assert_eq!(
        generated.content.as_str(),
        baseline.content.replacen("definePage(", header.as_str(), 1),
        "only the filename generic changes; all generated argument/body bytes remain exact",
    );
    assert!(!enabled.has_typed_router_imports());
    for token in ["unknownId", "after"] {
        let start = generated.content.find(token).unwrap();
        let authored = source.find(token).unwrap();
        for delta in [0, token.len()] {
            let generated_endpoint = u32::try_from(start + delta).unwrap();
            let authored_endpoint = u32::try_from(authored + delta).unwrap();
            assert_eq!(
                generated
                    .source_map
                    .get_original_position(generated_endpoint)
                    .unwrap()
                    .0,
                authored_endpoint,
                "preserve exact authored argument and following diagnostic endpoints",
            );
        }
    }
    let header_source =
        "<script setup lang=\"ts\">\ndefinePage(\n  { name: 'page' },\n);\n</script>";
    disabled
        .register_vue_file(&disabled_path, header_source)
        .unwrap();
    enabled
        .register_vue_file(&enabled_path, header_source)
        .unwrap();
    assert_eq!(
        enabled
            .find_by_original(&enabled_path)
            .unwrap()
            .content
            .as_str(),
        disabled
            .find_by_original(&disabled_path)
            .unwrap()
            .content
            .replacen("definePage(", header.as_str(), 1),
        "matching multiline header prefixes preserve every generated argument byte",
    );
    let mismatched_header = header_source.replace("\n  {", "\n\t{");
    disabled
        .register_vue_file(&disabled_path, &mismatched_header)
        .unwrap();
    enabled
        .register_vue_file(&enabled_path, &mismatched_header)
        .unwrap();
    // Setup lines are copied verbatim, so a tab-indented header matches too.
    assert_eq!(
        enabled
            .find_by_original(&enabled_path)
            .unwrap()
            .content
            .as_str(),
        disabled
            .find_by_original(&disabled_path)
            .unwrap()
            .content
            .replacen("definePage(", header.as_str(), 1),
        "a tab-indented multiline header keeps every generated argument byte",
    );
}
