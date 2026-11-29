//! A map-requested SFC compile builds its template map from the links the
//! native DOM emitter records, instead of a second, compatibility codegen
//! pass. Over the SFC fixtures, the module and its map are the bytes the
//! compatibility pass produced, with the render function inlined into
//! `setup` and beside it.

#![expect(
    clippy::disallowed_types,
    clippy::disallowed_macros,
    clippy::expect_used,
    reason = "tests assert by panicking; fixture paths and reports use std strings"
)]

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use vize_atelier_core::{CodegenOptions, TemplateSyntaxMode, options::CustomElementMatcher};
use vize_atelier_sfc::{
    SfcCompileExperimentalOptions, SfcCompileOptions, SfcParseOptions, SfcScriptOutputMode,
    compile_sfc_for_adapter_with_project, parse_sfc,
};
use vize_l0::profiler::global_profiler;

static PROFILER: Mutex<()> = Mutex::new(());

const RECORDED_MAP_COUNTER: &str = "atelier.dom.template.recorded_map";

/// The module and its map as JSON, or `None` when the SFC does not compile.
fn compile(
    source: &str,
    filename: &str,
    mode: SfcScriptOutputMode,
    map: bool,
) -> Option<(String, String)> {
    let mut options = SfcCompileOptions {
        parse: SfcParseOptions {
            filename: filename.into(),
            ..Default::default()
        },
        ..Default::default()
    };
    options.template.compiler_options = Some(vize_atelier_dom::DomCompilerOptions {
        source_map: map,
        ..Default::default()
    });
    let descriptor = parse_sfc(source, options.parse.clone()).ok()?;
    let result = compile_sfc_for_adapter_with_project(
        &descriptor,
        options,
        TemplateSyntaxMode::Standard,
        CustomElementMatcher::default(),
        CodegenOptions {
            source_map: map,
            ..Default::default()
        },
        mode,
        SfcCompileExperimentalOptions::default(),
        false,
        None,
    )
    .ok()?;
    let map = serde_json::to_string(&result.map).expect("map JSON");
    Some((result.code.to_string(), map))
}

fn fixtures() -> Vec<(String, String)> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests");
    let mut paths: Vec<PathBuf> = Vec::new();
    collect(&root.join("_fixtures/differential/compiler"), &mut paths);
    collect(&root.join("fixtures/davinci-matrix"), &mut paths);
    paths.sort();
    paths
        .into_iter()
        .map(|path| {
            let source = std::fs::read_to_string(&path).expect("fixture");
            let name = path
                .strip_prefix(&root)
                .expect("fixture path")
                .to_string_lossy()
                .into_owned();
            (name, source)
        })
        .filter(|(_, source)| source.contains("<template"))
        .collect()
}

fn collect(dir: &Path, paths: &mut Vec<PathBuf>) {
    for entry in std::fs::read_dir(dir).expect("fixture directory") {
        let path = entry.expect("fixture entry").path();
        let name = path.to_string_lossy();
        if path.is_dir() {
            collect(&path, paths);
        } else if name.ends_with(".vue") || name.ends_with(".vue.txt") {
            paths.push(path);
        }
    }
}

#[test]
fn recorded_template_maps_are_the_compatibility_maps_over_the_sfc_fixtures() {
    let _guard = PROFILER
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let fixtures = fixtures();
    let (mut compiled, mut compared, mut recorded) = (0, 0, 0);
    let mut mismatches = Vec::new();
    for mode in [
        SfcScriptOutputMode::InlineTemplate,
        SfcScriptOutputMode::SeparateTemplate,
    ] {
        for (name, source) in &fixtures {
            let filename = Path::new(name)
                .file_name()
                .expect("file name")
                .to_string_lossy()
                .trim_end_matches(".txt")
                .to_owned();
            let profiler = global_profiler();
            profiler.clear();
            profiler.enable();
            let native = compile(source, &filename, mode, true);
            let counters = profiler.counter_summary();
            profiler.disable();
            profiler.clear();
            let plain = compile(source, &filename, mode, false);
            let compat = vize_atelier_dom::differential::with_compatibility_maps(|| {
                compile(source, &filename, mode, true)
            });
            let (Some(native), Some(plain), Some(compat)) = (native, plain, compat) else {
                continue;
            };
            compiled += 1;
            recorded += counters
                .entries
                .iter()
                .find(|entry| entry.name == RECORDED_MAP_COUNTER)
                .map_or(0, |entry| entry.total);
            // Asking for a map never changes the module.
            assert_eq!(
                native.0, plain.0,
                "{mode:?} / {name}: the map changed the module"
            );
            // Where the compatibility pass kept its own module (it differs
            // from the native one), its map maps that module, not this one.
            if native.0 != compat.0 {
                continue;
            }
            compared += 1;
            if native.1 != compat.1 {
                mismatches.push(format!(
                    "{mode:?} / {name}\n  compat:   {}\n  recorded: {}",
                    compat.1, native.1
                ));
            }
        }
    }
    assert!(
        mismatches.is_empty(),
        "{} recorded maps differ:\n{}",
        mismatches.len(),
        mismatches.join("\n")
    );
    assert_eq!(
        (fixtures.len(), compiled, compared, recorded),
        (373, 710, 688, 624)
    );
}
