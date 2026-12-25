//! Stats cache must distinguish actual output-affecting whitespace modes.

use super::super::{cache::StatsCompileCache, compile_stats::compile_file_stats_with_cache};
use super::{BuildConfigSettings, CompileFileSettings, load_build_config};
use crate::commands::build::{BuildArgs, config::CompileStats};
use vize_atelier_core::{WhitespaceStrategy, parser::with_whitespace_mode};
use vize_compiler_sfc::{SfcCompileOptions, SfcParseOptions, compile_sfc, parse_sfc};
use vize_shared_lib::config::{
    CompilerConfigEntry, CompilerConfigEntryWithScript, ConfigExperimentalVueFlags,
    ConfigFeatureFlags,
};

#[test]
fn imported_type_stats_keep_distinct_project_authority() {
    let root = tempfile::tempdir().expect("projects");
    let source = "<script setup lang=\"ts\">import type { FooProps } from '@lib/FooProps'; const props = defineProps<FooProps>();</script><template><div>{{ props.bar }}</div></template>";
    let mut inputs = Vec::new();
    for (name, field_type) in [("first", "Record<string, unknown>"), ("second", "boolean")] {
        let project = root.path().join(name);
        std::fs::create_dir_all(project.join("src")).expect("source directory");
        std::fs::write(
            project.join("tsconfig.json"),
            r#"{"compilerOptions":{"paths":{"@lib/*":["./src/*"]}}}"#,
        )
        .expect("project config");
        std::fs::write(
            project.join("src/FooProps.ts"),
            vize_shared_lib::cstr!("export interface FooProps {{ bar?: {field_type} }}"),
        )
        .expect("type input");
        let path = project.join("Card.vue");
        std::fs::write(&path, source).expect("same source input");
        inputs.push(path);
    }
    let settings =
        CompileFileSettings::resolve(&BuildArgs::default(), load_build_config(true, None));
    let stats = CompileStats::new(2);
    let reference_first =
        compile_file_stats_with_cache(&inputs[0], &settings, &stats, &StatsCompileCache::default())
            .expect("first independent compile")
            .0;
    let reference_second =
        compile_file_stats_with_cache(&inputs[1], &settings, &stats, &StatsCompileCache::default())
            .expect("second independent compile")
            .0;
    assert_ne!(
        reference_first, reference_second,
        "different runtime constructors have different byte lengths"
    );
    let shared = StatsCompileCache::default();
    assert_eq!(
        compile_file_stats_with_cache(&inputs[0], &settings, &stats, &shared)
            .expect("first shared compile")
            .0,
        reference_first
    );
    assert_eq!(
        compile_file_stats_with_cache(&inputs[1], &settings, &stats, &shared)
            .expect("second shared compile")
            .0,
        reference_second
    );
}

#[test]
fn imported_type_stats_recover_unresolved_inputs_and_observe_type_file_edits() {
    let root = tempfile::tempdir().expect("project");
    let path = root.path().join("Card.vue");
    std::fs::create_dir_all(root.path().join("src")).expect("source directory");
    std::fs::write(
        root.path().join("tsconfig.json"),
        r#"{"compilerOptions":{"paths":{"@lib/*":["./src/*"]}}}"#,
    )
    .expect("config");
    std::fs::write(&path, "<script setup lang=\"ts\">import type { FooProps } from '@lib/FooProps'; const props = defineProps<FooProps>();</script><template><div>{{ props.bar }}</div></template>").expect("SFC");
    let settings =
        || CompileFileSettings::resolve(&BuildArgs::default(), load_build_config(true, None));
    let stats = CompileStats::new(1);
    let cache = StatsCompileCache::default();
    let failure = compile_file_stats_with_cache(&path, &settings(), &stats, &cache)
        .expect_err("unresolved imported type");
    assert_eq!(
        failure.error,
        "Cannot resolve imported macro type `FooProps` from `@lib/FooProps`."
    );
    let mut lengths = Vec::new();
    for field_type in ["Record<string, unknown>", "boolean"] {
        std::fs::write(
            root.path().join("src/FooProps.ts"),
            vize_shared_lib::cstr!("export interface FooProps {{ bar?: {field_type} }}"),
        )
        .expect("repair or edit type");
        let current = settings();
        let reference =
            compile_file_stats_with_cache(&path, &current, &stats, &StatsCompileCache::default())
                .expect("fresh independent compile")
                .0;
        let actual = compile_file_stats_with_cache(&path, &current, &stats, &cache)
            .expect("retained cache must observe a new session")
            .0;
        assert_eq!(actual, reference);
        lengths.push(actual);
    }
    assert_ne!(lengths[0], lengths[1]);
}

#[test]
fn entry_compiler_settings_apply_only_to_matching_files() {
    let project = tempfile::tempdir().unwrap();
    let legacy = project.path().join("src/legacy/Old.vue");
    let modern = project.path().join("src/New.vue");
    let config = BuildConfigSettings {
        project_root: Some(project.path().to_path_buf()),
        compiler_template_syntax: None,
        compiler_whitespace: Some("preserve"),
        features: ConfigFeatureFlags::default(),
        experimental_vue: ConfigExperimentalVueFlags::default(),
        ssr: None,
        vapor: None,
        props_destructure: None,
        custom_elements: Vec::new(),
        dialect: None,
        host_compiler: None,
        directive_contracts: vize_shared_lib::config::DirectiveContracts::EMPTY,
        compiler_entries: vec![CompilerConfigEntryWithScript::new(
            CompilerConfigEntry {
                base_path: None,
                files: Some(vec!["src/legacy/**".into()]),
                ignores: Vec::new(),
                template_syntax: Some("strict"),
                whitespace: Some("condense".into()),
                vapor: Some(true),
                custom_elements: vec!["legacy-*".into()],
            },
            Some(vize_shared_lib::config::CompilerPropsDestructure::False),
        )],
        config_dir: project.path().to_path_buf(),
    };
    let settings = CompileFileSettings::resolve(&BuildArgs::default(), config);
    let legacy_settings = settings.compiler_for_path(&legacy);
    assert_eq!(
        legacy_settings.props_destructure,
        vize_shared_lib::config::CompilerPropsDestructure::False
    );
    assert_eq!(
        settings.compiler_for_path(&modern).props_destructure,
        vize_shared_lib::config::CompilerPropsDestructure::True
    );
    assert_eq!(legacy_settings.whitespace, WhitespaceStrategy::Condense);
    assert_eq!(
        legacy_settings.template_syntax,
        vize_atelier_core::TemplateSyntaxMode::Strict
    );
    assert!(legacy_settings.vapor);
    assert_eq!(legacy_settings.custom_elements, ["legacy-*"]);
    let modern_settings = settings.compiler_for_path(&modern);
    assert_eq!(modern_settings.whitespace, WhitespaceStrategy::Preserve);
    assert_eq!(
        modern_settings.template_syntax,
        vize_atelier_core::TemplateSyntaxMode::Standard
    );
    assert!(!modern_settings.vapor);
    assert!(modern_settings.custom_elements.is_empty());
    assert_ne!(settings.cache_bits(&legacy), settings.cache_bits(&modern));

    let source = include_str!(
        "../../../../../../../tests/_fixtures/differential/compiler/cli-whitespace-7880/App.vue.txt"
    );
    let descriptor = parse_sfc(source, SfcParseOptions::default()).unwrap();
    let compile = |path| {
        settings
            .with_whitespace(path, || {
                compile_sfc(&descriptor, SfcCompileOptions::default())
            })
            .unwrap()
            .code
    };
    assert_ne!(compile(&modern), compile(&legacy));
}

#[test]
fn shared_stats_cache_keeps_whitespace_modes_and_restores_thread_local_parser_state() {
    let source = include_str!(
        "../../../../../../../tests/_fixtures/differential/compiler/cli-whitespace-7880/App.vue.txt"
    );
    let project = tempfile::tempdir().unwrap();
    let path = project.path().join("App.vue");
    std::fs::write(&path, source).unwrap();
    let cache = StatsCompileCache::default();
    let stats = CompileStats::new(7);
    let mut lengths = Vec::new();
    for (mode, hit, entries) in [
        (None, false, 1),
        (Some("preserve"), false, 2),
        (Some("condense"), true, 2),
        (Some("vue2-line-breaks"), false, 3),
        (Some("preserve"), true, 3),
        (None, true, 3),
        (Some("vue2-line-breaks"), true, 3),
    ] {
        let mut config = load_build_config(true, None);
        config.compiler_whitespace = mode;
        let settings = CompileFileSettings::resolve(&BuildArgs::default(), config);
        let (actual, profile) =
            compile_file_stats_with_cache(&path, &settings, &stats, &cache).unwrap();
        assert_eq!(cache.entries.lock().unwrap().len(), entries);
        if hit {
            assert_eq!(profile.parse_time, std::time::Duration::ZERO);
            assert_eq!(profile.compile_time, std::time::Duration::ZERO);
        }
        let descriptor = parse_sfc(
            source,
            SfcParseOptions {
                filename: "App.vue".into(),
                ..Default::default()
            },
        )
        .unwrap();
        let mut options = SfcCompileOptions::default();
        options.parse.filename = "App.vue".into();
        options.script.id = Some(path.to_string_lossy().as_ref().into());
        options.template.id = Some("App.vue".into());
        options.style.id = "App.vue".into();
        let expected =
            with_whitespace_mode(settings.whitespace, settings.legacy_line_breaks, || {
                compile_sfc(&descriptor, options)
            })
            .unwrap();
        assert!(expected.errors.is_empty());
        assert_eq!(actual, expected.code.len());
        lengths.push(actual);
        // The existing RAII scope must leave an ordinary subsequent compile condensed.
        let ordinary = compile_sfc(&descriptor, SfcCompileOptions::default()).unwrap();
        assert_eq!(
            ordinary.code,
            with_whitespace_mode(WhitespaceStrategy::Condense, false, || compile_sfc(
                &descriptor,
                SfcCompileOptions::default()
            ))
            .unwrap()
            .code
        );
    }
    assert_ne!(lengths[0], lengths[1]);
    assert_eq!(lengths[0], lengths[2]);
    assert_eq!(lengths[1], lengths[4]);
    assert_eq!(lengths[0], lengths[5]);
    assert_eq!(lengths[3], lengths[6]);
    assert_eq!(cache.entries.lock().unwrap().len(), 3);
}

#[test]
fn props_destructure_modes_reach_normal_stats_and_shared_cache_compilation() {
    use super::super::compile::compile_file_with_profile;
    use vize_shared_lib::config::CompilerPropsDestructure;
    let project = tempfile::tempdir().unwrap();
    let path = project.path().join("Layout.vue");
    std::fs::write(&path, "<script setup>const { count: initial = 1 } = defineProps(['count']);</script><template>{{ initial }}</template>").unwrap();
    let stats = CompileStats::new(8);
    let shared = StatsCompileCache::default();
    let mut keys = Vec::new();
    let mut modules = Vec::new();
    for mode in [
        CompilerPropsDestructure::True,
        CompilerPropsDestructure::False,
        CompilerPropsDestructure::Error,
    ] {
        let mut config = load_build_config(true, None);
        config.props_destructure = Some(mode);
        let settings = CompileFileSettings::resolve(&BuildArgs::default(), config);
        keys.push(settings.cache_bits(&path));
        let normal = compile_file_with_profile(&path, &settings, &stats);
        let cached = compile_file_stats_with_cache(&path, &settings, &stats, &shared);
        if mode == CompilerPropsDestructure::Error {
            assert_eq!(
                normal.err().unwrap().error,
                "Props destructure is explicitly prohibited via config."
            );
            assert_eq!(
                cached.unwrap_err().error,
                "Props destructure is explicitly prohibited via config."
            );
        } else {
            let (output, _, _) = normal.unwrap();
            let fresh = compile_file_stats_with_cache(
                &path,
                &settings,
                &stats,
                &StatsCompileCache::default(),
            )
            .unwrap()
            .0;
            assert_eq!(cached.unwrap().0, fresh);
            assert_eq!(output.code.len(), fresh);
            modules.push(output.code);
        }
    }
    assert_ne!(keys[0], keys[1]);
    assert_ne!(keys[0], keys[2]);
    assert_ne!(keys[1], keys[2]);
    assert_ne!(modules[0], modules[1]);
    let captures: Vec<_> = modules[1]
        .lines()
        .map(str::trim)
        .filter(|line| line.starts_with("const {"))
        .collect();
    assert_eq!(captures, ["const { count: initial = 1 } = __props;"]);
}

#[test]
fn with_defaults_modes_match_normal_stats_and_shared_cache_outputs() {
    use super::super::compile::compile_file_with_profile;
    use vize_shared_lib::config::CompilerPropsDestructure;
    let project = tempfile::tempdir().unwrap();
    let path = project.path().join("Layout.vue");
    for init in [
        "withDefaults(defineProps<{ count?: number }>(), { count: 1 })",
        "(withDefaults)((defineProps)<{ count?: number }>(), { count: 1 })",
        "withDefaults((defineProps<{ count?: number }>()), { count: 1 })",
        "withDefaults(defineProps<{ count?: number }>(), { count: 1 }) as any",
    ] {
        let source = vize_shared_lib::cstr!(
            "<script setup lang=\"ts\">const {{ count }} = {init};</script><template>{{{{ count }}}}</template>"
        );
        std::fs::write(&path, source.as_bytes()).unwrap();
        let stats = CompileStats::new(8);
        let shared = StatsCompileCache::default();
        let mut modules = Vec::new();
        for mode in [
            None,
            Some(CompilerPropsDestructure::True),
            Some(CompilerPropsDestructure::False),
            Some(CompilerPropsDestructure::Error),
        ] {
            let mut config = load_build_config(true, None);
            config.props_destructure = mode;
            let settings = CompileFileSettings::resolve(&BuildArgs::default(), config);
            let (normal, _, _) = compile_file_with_profile(&path, &settings, &stats).unwrap();
            let cached = compile_file_stats_with_cache(&path, &settings, &stats, &shared).unwrap();
            let fresh = compile_file_stats_with_cache(
                &path,
                &settings,
                &stats,
                &StatsCompileCache::default(),
            )
            .unwrap();
            assert_eq!(cached.0, fresh.0);
            assert_eq!(normal.code.len(), fresh.0);
            modules.push(normal.code);
        }
        for module in &modules[1..] {
            assert_eq!(module, &modules[0]);
        }
    }
}

#[test]
fn script_only_entry_scopes_reach_normal_stats_and_shared_cache_compilation() {
    use super::super::compile::compile_file_with_profile;
    use vize_shared_lib::config::{CompilerPropsDestructure, ConfigDocument};
    let project = tempfile::tempdir().unwrap();
    let document: ConfigDocument = serde_json::from_str(
        r#"{"entries":[
            {"files":["src/**"],"ignores":["src/ignored/**"],
             "compiler":{"script":{"propsDestructure":false}}},
            {"files":["src/modern/**"],"compiler":{"script":{"propsDestructure":true}}},
            {"files":["src/error/**"],"compiler":{"script":{"propsDestructure":"error"}}}
        ]}"#,
    )
    .unwrap();
    assert!(document.compiler_entries().is_empty());
    let mut config = load_build_config(true, None);
    config.config_dir = project.path().to_path_buf();
    config.compiler_entries = document.compiler_entries_with_script();
    let settings = CompileFileSettings::resolve(&BuildArgs::default(), config);
    let shared = StatsCompileCache::default();
    let stats = CompileStats::new(4);
    for (relative, mode) in [
        ("src/Captured.vue", CompilerPropsDestructure::False),
        ("src/modern/Reactive.vue", CompilerPropsDestructure::True),
        ("src/error/Rejected.vue", CompilerPropsDestructure::Error),
        ("src/ignored/Default.vue", CompilerPropsDestructure::True),
    ] {
        let path = project.path().join(relative);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, "<script setup>const { count } = defineProps(['count']);</script><template>{{ count }}</template>").unwrap();
        assert_eq!(settings.compiler_for_path(&path).props_destructure, mode);
        let normal = compile_file_with_profile(&path, &settings, &stats);
        let cached = compile_file_stats_with_cache(&path, &settings, &stats, &shared);
        if mode == CompilerPropsDestructure::Error {
            assert_eq!(
                normal.err().unwrap().error,
                "Props destructure is explicitly prohibited via config."
            );
            assert_eq!(
                cached.unwrap_err().error,
                "Props destructure is explicitly prohibited via config."
            );
        } else {
            let (output, _, _) = normal.unwrap();
            let fresh = compile_file_stats_with_cache(
                &path,
                &settings,
                &stats,
                &StatsCompileCache::default(),
            )
            .unwrap();
            assert_eq!(output.code.len(), fresh.0);
            assert_eq!(cached.unwrap().0, fresh.0);
        }
    }
    assert_ne!(
        settings.cache_bits(&project.path().join("src/Captured.vue")),
        settings.cache_bits(&project.path().join("src/modern/Reactive.vue"))
    );
}
