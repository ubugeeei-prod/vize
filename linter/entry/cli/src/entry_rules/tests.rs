use super::{
    GlobSequence, LintPlanScope, LinterRuleResolver, component_registration_globals,
    resolved_disabled_rules,
};
use std::{collections::BTreeMap, fs, path::PathBuf};
use vize_cli_shared::config::{
    LintRuleSeverity as Severity, LinterConfig, LinterConfigEntry, LinterConfigPlan,
};
use vize_linter::{LintPreset, Linter};
use vize_shared_lib::FxHashMap;

const IMPORTED_STORE_SFC: &str = r#"<script setup lang="ts">
import { useCounterStore } from "./store"
const { count, actions } = useCounterStore()
</script>
"#;

fn rules(entries: &[(&str, Severity)]) -> FxHashMap<vize_shared_lib::String, Severity> {
    entries
        .iter()
        .map(|(name, severity)| ((*name).into(), *severity))
        .collect()
}

fn entry(
    base_path: Option<&str>,
    files: Option<Vec<&str>>,
    ignores: Vec<&str>,
    entries: &[(&str, Severity)],
) -> LinterConfigEntry {
    LinterConfigEntry {
        base_path: base_path.map(Into::into),
        files: files.map(|patterns| patterns.into_iter().map(Into::into).collect()),
        ignores: ignores.into_iter().map(Into::into).collect(),
        rules: rules(entries),
    }
}

fn severity_map(config: &LinterConfig) -> BTreeMap<&str, Severity> {
    config
        .rules
        .iter()
        .map(|(name, severity)| (name.as_str(), *severity))
        .collect()
}

#[test]
fn file_globs_preserve_ordered_repeats_and_fail_closed_when_all_are_invalid() {
    let ordered = GlobSequence::new(&[
        "src/**/*.vue".into(),
        "!src/generated/**".into(),
        "src/**/*.vue".into(),
    ]);
    assert!(ordered.matches_files("src/generated/drop.vue"));

    let negative_only = GlobSequence::new(&["!src/generated/**".into()]);
    assert!(negative_only.matches_files("src/App.vue"));
    assert!(!negative_only.matches_files("src/generated/drop.vue"));

    let invalid = GlobSequence::new(&["[unterminated".into(), "\0**/*.vue".into()]);
    assert!(!invalid.matches_files("src/App.vue"));
}

#[test]
fn directory_form_file_globs_select_their_whole_subtree() {
    let directory = GlobSequence::new(&["src/pages".into()]);
    assert!(directory.matches_files("src/pages/index.vue"));
    assert!(directory.matches_files("src/pages/nested/index.vue"));
    assert!(!directory.matches_files("src/components/Card.vue"));
}

#[test]
fn escaped_metacharacters_match_literals_and_ignores_use_the_same_matcher() {
    let brackets = GlobSequence::new(&["pages/users/\\[id\\].vue".into()]);
    assert!(brackets.matches_files("pages/users/[id].vue"));
    assert!(!brackets.matches_files("pages/users/id.vue"));
    let closing = GlobSequence::new(&["pages/users/\\].vue".into()]);
    assert!(closing.matches_files("pages/users/].vue"));
    assert!(!closing.matches_files("pages/users/x.vue"));
    let star = GlobSequence::new(&["pages/users/\\*.vue".into()]);
    assert!(star.matches_files("pages/users/*.vue"));
    assert!(!star.matches_files("pages/users/id.vue"));
    let question = GlobSequence::new(&["pages/users/\\?.vue".into()]);
    assert!(question.matches_files("pages/users/?.vue"));
    assert!(!question.matches_files("pages/users/a.vue"));
    let braces = GlobSequence::new(&["pages/users/\\{id\\}.vue".into()]);
    assert!(braces.matches_files("pages/users/{id}.vue"));
    assert!(!braces.matches_files("pages/users/id.vue"));
    let class = GlobSequence::new(&["pages/users/[[]id].vue".into()]);
    assert!(class.matches_files("pages/users/[id].vue"));
    assert!(!class.matches_files("pages/users/id.vue"));

    let project = tempfile::tempdir().unwrap();
    let scope = LintPlanScope::new(
        None,
        None,
        &["pages/users/\\[id\\].vue".into()],
        project.path(),
        project.path(),
    );
    let dynamic = project.path().join("pages/users/[id].vue");
    assert!(scope.ignores(&dynamic));
    assert!(!scope.ignores(&project.path().join("pages/users/index.vue")));
}

#[test]
fn negated_globs_keep_their_marker_when_relative_prefixes_are_stripped() {
    for pattern in ["!./src/generated/**", "!.\\src\\generated\\**"] {
        let sequence = GlobSequence::new(&["src/**/*.vue".into(), pattern.into()]);
        assert!(sequence.matches_files("src/App.vue"), "{pattern}");
        assert!(
            !sequence.matches_files("src/generated/drop.vue"),
            "{pattern}"
        );
    }
}

#[test]
fn resolves_whole_rule_maps_for_each_distinct_glob_set_once() {
    let project = tempfile::tempdir().unwrap();
    for file in [
        "src/components/App.vue",
        "src/components/App.test.vue",
        "src/generated/drop.vue",
        "src/generated/keep.vue",
        "packages/admin/src/Page.vue",
        "packages/admin/src/private/Secret.vue",
        "outside/Other.vue",
    ] {
        let path = project.path().join(file);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, "").unwrap();
    }

    let plan = LinterConfigPlan {
        base: LinterConfig {
            rules: rules(&[("base", Severity::Error), ("shared", Severity::Warn)]),
            ..LinterConfig::default()
        },
        entries: vec![
            entry(
                None,
                Some(vec!["src/**/*.{vue,tsx}"]),
                vec![],
                &[("first", Severity::Warn), ("shared", Severity::Error)],
            ),
            entry(
                None,
                Some(vec![
                    "src/**/*.vue",
                    "src/**/*.vue",
                    "!src/**/*.test.vue",
                    "[unterminated",
                    "\0**/*.vue",
                ]),
                vec!["src/generated/**", "!src/generated/keep.vue"],
                &[("second", Severity::Error), ("shared", Severity::Off)],
            ),
            entry(
                Some("packages\\admin"),
                Some(vec!["src\\**\\*.vue"]),
                vec!["src/private/**"],
                &[("admin", Severity::Warn)],
            ),
            entry(None, Some(vec![]), vec![], &[("empty", Severity::Error)]),
        ],
        global_ignores: vec![],
        rule_options: Default::default(),
    };
    let files = vec![
        PathBuf::from("src/components/App.vue"),
        PathBuf::from("src/components/App.test.vue"),
        PathBuf::from("src/generated/drop.vue"),
        PathBuf::from("src/generated/keep.vue"),
        PathBuf::from("packages\\admin\\src\\Page.vue"),
        PathBuf::from("packages/admin/src/private/Secret.vue"),
        PathBuf::from("outside/Other.vue"),
    ];
    let resolved = LinterRuleResolver::new(plan, project.path(), project.path())
        .resolve_files(&files, project.path());
    let actual = files
        .iter()
        .zip(resolved.file_config_indices.iter())
        .map(|(file, config)| {
            (
                file.to_string_lossy().replace('\\', "/"),
                severity_map(&resolved.configs[*config]),
            )
        })
        .collect::<BTreeMap<_, _>>();

    assert_eq!(
        actual,
        BTreeMap::from([
            (
                "outside/Other.vue".into(),
                BTreeMap::from([("base", Severity::Error), ("shared", Severity::Warn)]),
            ),
            (
                "packages/admin/src/Page.vue".into(),
                BTreeMap::from([
                    ("admin", Severity::Warn),
                    ("base", Severity::Error),
                    ("shared", Severity::Warn),
                ]),
            ),
            (
                "packages/admin/src/private/Secret.vue".into(),
                BTreeMap::from([("base", Severity::Error), ("shared", Severity::Warn)]),
            ),
            (
                "src/components/App.test.vue".into(),
                BTreeMap::from([
                    ("base", Severity::Error),
                    ("first", Severity::Warn),
                    ("shared", Severity::Error),
                ]),
            ),
            (
                "src/components/App.vue".into(),
                BTreeMap::from([
                    ("base", Severity::Error),
                    ("first", Severity::Warn),
                    ("second", Severity::Error),
                    ("shared", Severity::Off),
                ]),
            ),
            (
                "src/generated/drop.vue".into(),
                BTreeMap::from([
                    ("base", Severity::Error),
                    ("first", Severity::Warn),
                    ("shared", Severity::Error),
                ]),
            ),
            (
                "src/generated/keep.vue".into(),
                BTreeMap::from([
                    ("base", Severity::Error),
                    ("first", Severity::Warn),
                    ("second", Severity::Error),
                    ("shared", Severity::Off),
                ]),
            ),
        ]),
    );
    assert_eq!(resolved.configs.len(), 4);
}

fn lint_imported_store(
    config: &LinterConfig,
    filename: &std::path::Path,
    pinia_available: bool,
) -> usize {
    Linter::with_preset(LintPreset::Ecosystem)
        .with_disabled_rules(resolved_disabled_rules(config, pinia_available))
        .lint_sfc(IMPORTED_STORE_SFC, filename.to_string_lossy().as_ref())
        .diagnostics
        .iter()
        .filter(|diagnostic| diagnostic.rule_name == "ecosystem/pinia-prefer-store-to-refs")
        .count()
}

#[test]
fn pinia_rule_requires_a_resolvable_project_dependency() {
    let project = tempfile::tempdir().unwrap();
    let imported = project.path().join("src/Imported.vue");
    fs::create_dir_all(imported.parent().unwrap()).unwrap();
    fs::write(&imported, IMPORTED_STORE_SFC).unwrap();

    let resolve = || {
        LinterRuleResolver::new(LinterConfigPlan::default(), project.path(), project.path())
            .resolve_files(std::slice::from_ref(&imported), project.path())
    };
    let without_pinia = resolve();
    assert_eq!(without_pinia.configs.len(), 1);
    assert_eq!(
        lint_imported_store(
            &without_pinia.configs[0],
            &imported,
            without_pinia.pinia_available[0],
        ),
        0,
        "an imported use*Store composable is not Pinia evidence by itself",
    );

    fs::create_dir_all(project.path().join("node_modules/pinia")).unwrap();
    fs::write(
        project.path().join("node_modules/pinia/package.json"),
        r#"{"name":"pinia","version":"3.0.0"}"#,
    )
    .unwrap();
    let with_pinia = resolve();
    assert_eq!(with_pinia.configs.len(), 1);
    assert_eq!(
        lint_imported_store(
            &with_pinia.configs[0],
            &imported,
            with_pinia.pinia_available[0]
        ),
        1,
        "a resolvable Pinia dependency must preserve the real-store warning",
    );
}

#[test]
fn pinia_availability_isolated_per_monorepo_package() {
    let project = tempfile::tempdir().unwrap();
    let plain = project.path().join("packages/plain/src/Imported.vue");
    let pinia = project.path().join("packages/pinia/src/Imported.vue");
    for file in [&plain, &pinia] {
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, IMPORTED_STORE_SFC).unwrap();
    }
    fs::create_dir_all(project.path().join("packages/pinia/node_modules/pinia")).unwrap();
    fs::write(
        project
            .path()
            .join("packages/pinia/node_modules/pinia/package.json"),
        r#"{"name":"pinia","version":"3.0.0"}"#,
    )
    .unwrap();

    let files = vec![plain.clone(), pinia.clone()];
    let resolved =
        LinterRuleResolver::new(LinterConfigPlan::default(), project.path(), project.path())
            .resolve_files(&files, project.path());
    assert_eq!(
        resolved.configs.len(),
        2,
        "dependency availability must participate in linter grouping",
    );
    let plain_config = &resolved.configs[resolved.file_config_indices[0]];
    let pinia_config = &resolved.configs[resolved.file_config_indices[1]];
    assert_eq!(
        lint_imported_store(
            plain_config,
            &plain,
            resolved.pinia_available[resolved.file_config_indices[0]],
        ),
        0,
    );
    assert_eq!(
        lint_imported_store(
            pinia_config,
            &pinia,
            resolved.pinia_available[resolved.file_config_indices[1]],
        ),
        1,
    );
    assert!(!resolved.pinia_available[resolved.file_config_indices[0]]);
    assert!(resolved.pinia_available[resolved.file_config_indices[1]]);
}

#[test]
fn router_components_are_registered_only_by_a_resolvable_vue_router() {
    const ROUTER_SFC: &str = "<template><RouterLink to=\"/\" /><router-view /></template>\n";
    let project = tempfile::tempdir().unwrap();
    let plain = project.path().join("packages/plain/App.vue");
    let routed = project.path().join("packages/routed/App.vue");
    for file in [&plain, &routed] {
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, ROUTER_SFC).unwrap();
    }
    let router = project
        .path()
        .join("packages/routed/node_modules/vue-router");
    fs::create_dir_all(&router).unwrap();
    fs::write(router.join("package.json"), r#"{"name":"vue-router"}"#).unwrap();

    let files = vec![plain.clone(), routed.clone()];
    let resolved =
        LinterRuleResolver::new(LinterConfigPlan::default(), project.path(), project.path())
            .resolve_files(&files, project.path());
    let warnings = |index: usize, file: &PathBuf| {
        let available = resolved.vue_router_available[resolved.file_config_indices[index]];
        let mut linter = Linter::with_preset(LintPreset::Opinionated);
        if let Some(globals) = component_registration_globals(None, available, false) {
            linter = linter.with_component_registration_globals(globals);
        }
        linter
            .lint_sfc(ROUTER_SFC, file.to_string_lossy().as_ref())
            .diagnostics
            .iter()
            .filter(|diagnostic| diagnostic.rule_name == "vue/require-component-registration")
            .count()
    };
    assert_eq!(
        warnings(0, &plain),
        2,
        "no vue-router, no implicit Router names"
    );
    assert_eq!(
        warnings(1, &routed),
        0,
        "an installed vue-router registers both"
    );
}

#[test]
fn nuxt_builtins_are_registered_only_by_a_resolvable_nuxt_package() {
    const NUXT_SFC: &str = "<template><NuxtLayout><NuxtPage /><NuxtLink to=\"/\" /><ClientOnly /><UnknownWidget /></NuxtLayout></template>\n";
    let project = tempfile::tempdir().unwrap();
    let plain = project.path().join("packages/plain/App.vue");
    let nuxt_app = project.path().join("packages/nuxt-app/App.vue");
    for file in [&plain, &nuxt_app] {
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, NUXT_SFC).unwrap();
    }
    let nuxt = project.path().join("packages/nuxt-app/node_modules/nuxt");
    fs::create_dir_all(&nuxt).unwrap();
    fs::write(nuxt.join("package.json"), r#"{"name":"nuxt"}"#).unwrap();

    let files = vec![plain.clone(), nuxt_app.clone()];
    let resolved =
        LinterRuleResolver::new(LinterConfigPlan::default(), project.path(), project.path())
            .resolve_files(&files, project.path());
    let warnings = |index: usize, file: &PathBuf| {
        let group = resolved.file_config_indices[index];
        let globals = component_registration_globals(
            None,
            resolved.vue_router_available[group],
            resolved.nuxt_available[group],
        )
        .unwrap_or_default();
        Linter::with_preset(LintPreset::Opinionated)
            .with_component_registration_globals(globals)
            .lint_sfc(NUXT_SFC, file.to_string_lossy().as_ref())
            .diagnostics
            .iter()
            .filter(|diagnostic| diagnostic.rule_name == "vue/require-component-registration")
            .count()
    };
    assert_eq!(
        warnings(0, &plain),
        5,
        "plain Vue keeps every unknown tag strict"
    );
    assert_eq!(
        warnings(1, &nuxt_app),
        1,
        "Nuxt built-ins are global while a genuinely missing component remains"
    );
}
