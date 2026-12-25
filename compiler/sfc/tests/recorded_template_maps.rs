//! A map-requested SFC compile builds its template map from the links the
//! native DOM emitter records, instead of a second, compatibility codegen
//! pass. Over the SFC fixtures, the module and its map are the bytes the
//! compatibility pass produced, with the render function inlined into
//! `setup` and beside it.
//!
//! Every fixture is accounted for in both modes, pinned by name: the lane its
//! map took, the error every lane stopped at, or, where the native module
//! differs from the compatibility one, the segments of both maps over the
//! lines that differ.

#![expect(
    clippy::disallowed_types,
    clippy::disallowed_macros,
    clippy::expect_used,
    clippy::indexing_slicing,
    reason = "tests assert by panicking; fixture paths and reports use std strings"
)]

mod recorded_template_maps {
    pub(super) mod segments;
}

use std::collections::BTreeMap;
use std::fmt::Write as _;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use recorded_template_maps::segments::{self, Segment};
use vize_atelier_core::{CodegenOptions, TemplateSyntaxMode, options::CustomElementMatcher};
use vize_compiler_sfc::{
    SfcCompileExperimentalOptions, SfcCompileOptions, SfcParseOptions, SfcScriptOutputMode,
    compile_sfc_for_adapter_with_project, parse_sfc,
};
use vize_shared_lib::profiler::global_profiler;

static PROFILER: Mutex<()> = Mutex::new(());

const RECORDED_MAP_COUNTER: &str = "atelier.dom.template.recorded_map";
const MODES: [SfcScriptOutputMode; 2] = [
    SfcScriptOutputMode::InlineTemplate,
    SfcScriptOutputMode::SeparateTemplate,
];

/// One lane's module with its diagnostics, and its map as JSON; or the error
/// the compile stopped at.
type Compiled = Result<Output, String>;

#[derive(Debug, PartialEq)]
struct Output {
    code: String,
    diagnostics: String,
    map: String,
}

fn compile(source: &str, filename: &str, mode: SfcScriptOutputMode, map: bool) -> Compiled {
    let mut options = SfcCompileOptions {
        parse: SfcParseOptions {
            filename: filename.into(),
            ..Default::default()
        },
        ..Default::default()
    };
    options.template.compiler_options = Some(vize_compiler_vdom::DomCompilerOptions {
        source_map: map,
        ..Default::default()
    });
    let descriptor = parse_sfc(source, options.parse.clone())
        .map_err(|error| format!("parse: {}", error.message))?;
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
    .map_err(|error| format!("compile: {}", error.message))?;
    Ok(Output {
        code: result.code.as_str().to_owned(),
        diagnostics: format!("{:?} {:?}", result.errors, result.warnings),
        map: serde_json::to_string(&result.map).expect("map JSON"),
    })
}

/// The three lanes of one compile: with the native map (and whether the
/// native emitter recorded it), without a map, and with the compatibility
/// map.
struct Lanes {
    native: Compiled,
    recorded: bool,
    plain: Compiled,
    compat: Compiled,
}

fn lanes(source: &str, filename: &str, mode: SfcScriptOutputMode) -> Lanes {
    let profiler = global_profiler();
    profiler.clear();
    profiler.enable();
    let native = compile(source, filename, mode, true);
    let counters = profiler.counter_summary();
    profiler.disable();
    profiler.clear();
    let recorded = counters
        .entries
        .iter()
        .find(|entry| entry.name == RECORDED_MAP_COUNTER)
        .map_or(0, |entry| entry.total);
    assert!(recorded <= 1, "{filename}: recorded {recorded} maps");
    Lanes {
        native,
        recorded: recorded == 1,
        plain: compile(source, filename, mode, false),
        compat: vize_compiler_vdom::differential::with_compatibility_maps(|| {
            compile(source, filename, mode, true)
        }),
    }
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
                .replace('\\', "/");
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

fn filename(name: &str) -> &str {
    let file = name.rsplit('/').next().unwrap_or(name);
    file.strip_suffix(".txt").unwrap_or(file)
}

/// Where the outcome of every fixture is pinned by name; the test rewrites it
/// when `VIZE_RECORDED_TEMPLATE_MAPS_WRITE` is set.
const LEDGER: &str = "tests/recorded_template_maps/outcomes.txt";
const OWN_MODULE: &str = "recorded, over its own module";

#[test]
fn recorded_template_maps_are_the_compatibility_maps_over_the_sfc_fixtures() {
    let _guard = PROFILER
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let fixtures = fixtures();
    // Outcome text to the modes it was seen in, by fixture.
    let mut outcomes: BTreeMap<(&str, String), Vec<String>> = BTreeMap::new();
    let mut mismatches = Vec::new();
    for mode in MODES {
        for (name, source) in &fixtures {
            let lanes = lanes(source, filename(name), mode);
            let mut outcome = |text: String| {
                outcomes
                    .entry((name, text))
                    .or_default()
                    .push(format!("{mode:?}"));
            };
            let (native, plain, compat) = match (lanes.native, lanes.plain, lanes.compat) {
                (Ok(native), Ok(plain), Ok(compat)) => (native, plain, compat),
                (Err(native), Err(plain), Err(compat)) => {
                    assert_eq!((&native, &native), (&plain, &compat), "{mode:?} / {name}");
                    assert!(!lanes.recorded, "{mode:?} / {name}: recorded a failed map");
                    outcome(format!("every lane fails\n  {native}\n"));
                    continue;
                }
                (native, plain, compat) => {
                    mismatches.push(format!(
                        "{mode:?} / {name}: lanes disagree\n  {native:?}\n  {plain:?}\n  {compat:?}"
                    ));
                    continue;
                }
            };
            // Asking for a map changes neither the module nor its diagnostics.
            assert_eq!(
                (&native.code, &native.diagnostics),
                (&plain.code, &plain.diagnostics),
                "{mode:?} / {name}: the map changed the module"
            );
            assert_eq!(
                native.diagnostics, compat.diagnostics,
                "{mode:?} / {name}: diagnostics"
            );
            if native.code != compat.code {
                assert!(lanes.recorded, "{mode:?} / {name}: an unrecorded module");
                outcome(own_module_report(source, &native, &compat));
                continue;
            }
            if native.map != compat.map {
                mismatches.push(format!(
                    "{mode:?} / {name}\n  compat:   {}\n  recorded: {}",
                    compat.map, native.map
                ));
            }
            let lane = if lanes.recorded {
                "recorded"
            } else {
                "compatibility lane"
            };
            outcome(format!("{lane}, the same map\n"));
        }
    }
    assert_eq!(mismatches, Vec::<String>::new());
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join(LEDGER);
    let measured: BTreeMap<String, String> = outcomes
        .into_iter()
        .map(|((name, text), modes)| {
            (
                format!("{name} [{}]", modes.join(", ")),
                text.trim_end().to_owned(),
            )
        })
        .collect();
    if std::env::var_os("VIZE_RECORDED_TEMPLATE_MAPS_WRITE").is_some() {
        let mut text = String::new();
        for (name, outcome) in &measured {
            writeln!(text, "{name}: {outcome}\n").expect("ledger");
        }
        std::fs::write(&path, format!("{}\n", text.trim_end())).expect("write the ledger");
    }
    let text = std::fs::read_to_string(&path)
        .expect("ledger")
        .replace("\r\n", "\n");
    let pinned: BTreeMap<String, String> = text
        .trim_end()
        .split("\n\n")
        .map(|record| {
            let (name, outcome) = record.split_once("]: ").expect("ledger record");
            (format!("{name}]"), outcome.to_owned())
        })
        .collect();
    let (known, new): (BTreeMap<_, _>, BTreeMap<_, _>) = measured
        .into_iter()
        .partition(|(name, _)| pinned.contains_key(name));
    assert_eq!(
        known, pinned,
        "update {LEDGER} only for an intended outcome"
    );
    // A fixture added since only has to obey the laws above, unless a lane
    // writes a module of its own, or only one of its modes is pinned.
    let is_pinned = |name: &str| {
        pinned.keys().any(|key| {
            key.split_once(" [")
                .is_some_and(|(pinned, _)| pinned == name)
        })
    };
    let unpinned: Vec<_> = new
        .iter()
        .filter(|(name, outcome)| {
            outcome.starts_with(OWN_MODULE)
                || name
                    .split_once(" [")
                    .is_some_and(|(name, _)| is_pinned(name))
        })
        .collect();
    assert_eq!(unpinned, Vec::new(), "pin these outcomes in {LEDGER}");
}

/// Where the native module is its own, its map agrees with the compatibility
/// map on every line the two modules share, and both maps' segments over the
/// lines they do not are reported.
fn own_module_report(source: &str, native: &Output, compat: &Output) -> String {
    let (native_lines, compat_lines): (Vec<&str>, Vec<&str>) =
        (native.code.lines().collect(), compat.code.lines().collect());
    let shared = |pairs: &mut dyn Iterator<Item = (&&str, &&str)>| {
        pairs
            .take_while(|(native, compat)| native == compat)
            .count()
    };
    let before = shared(&mut native_lines.iter().zip(&compat_lines));
    let longest_tail = native_lines.len().min(compat_lines.len()) - before;
    let after = shared(
        &mut native_lines
            .iter()
            .rev()
            .zip(compat_lines.iter().rev())
            .take(longest_tail),
    );
    let mut report = format!("{OWN_MODULE}\n");
    let mut shared_segments = Vec::new();
    for (label, output, lines) in [
        ("native", native, &native_lines),
        ("compat", compat, &compat_lines),
    ] {
        let own = before..lines.len() - after;
        for line in &lines[own.clone()] {
            writeln!(report, "{}", format!("  {label}: {line}").trim_end()).expect("report");
        }
        let (mut inside, mut outside) = (Vec::new(), Vec::new());
        for segment in segments::decode(&output.map) {
            if own.contains(&segment.line) {
                inside.push(segment);
            } else {
                // Lines after the changed ones compare from the end.
                let line = if segment.line < before {
                    (0, segment.line)
                } else {
                    (1, lines.len() - segment.line)
                };
                outside.push((line, segment.column, segment.authored, segment.name.clone()));
            }
        }
        for segment in &inside {
            writeln!(
                report,
                "  {label} map: {}",
                segment.text(&output.code, source)
            )
            .expect("report");
        }
        shared_segments.push(outside);
    }
    assert_eq!(shared_segments[0], shared_segments[1], "{report}");
    assert_tokens(source, native);
    report
}

/// Every named segment of `output`'s map is the name's own bytes in the
/// `.vue` file, and reads it in the module.
fn assert_tokens(source: &str, output: &Output) {
    let named = |segment: &Segment| {
        let Some(name) = segment.name.as_deref() else {
            return true;
        };
        let (generated, authored) = (
            segments::at(&output.code, segment.line, segment.column),
            segments::at(source, segment.authored.0, segment.authored.1),
        );
        let identifier = generated
            .split(|ch: char| !(ch.is_alphanumeric() || "_$.".contains(ch)))
            .next()
            .unwrap_or_default();
        authored.starts_with(name) && identifier.rsplit('.').any(|part| part == name)
    };
    let wrong: Vec<String> = segments::decode(&output.map)
        .iter()
        .filter(|segment| !named(segment))
        .map(|segment| segment.text(&output.code, source))
        .collect();
    assert_eq!(wrong, Vec::<String>::new());
}

/// Loops whose items carry static props: an item without a key writes its
/// props object on its own, and only its dynamic props are linked.
#[test]
fn loop_items_with_a_static_ref_keep_the_compatibility_module_and_map() {
    let _guard = PROFILER
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let script = "<script setup lang=\"ts\">\nimport { ref } from 'vue'\nimport Row from './Row.vue'\nconst rows = ref([])\nconst items = ref([1, 2])\n</script>\n";
    for template in [
        "<Row v-for=\"item in items\" ref=\"rows\" />",
        "<Row v-for=\"item in items\" ref=\"rows\" :label=\"item\" />",
        "<Row v-for=\"(item, index) in items\" ref=\"rows\" class=\"row\" @pick=\"rows.push(item + index)\" />",
        "<Row v-for=\"item in items\" :key=\"item\" ref=\"rows\" class=\"row\" />",
        "<Remote v-for=\"item in items\" ref=\"rows\" title=\"t\" />",
        "<li v-for=\"item in items\" ref=\"rows\">{{ item }}</li>",
        "<template v-for=\"item in items\"><Row ref=\"rows\" title=\"t\" /></template>",
        "<Row v-for=\"{ a, b = ')' } in items\" ref=\"rows\" :label=\"a + b\" />",
        "<Row v-for=\"({ a = /[,)]/ }, key, index) in items\" ref=\"rows\" :label=\"a\" :at=\"key + index\" />",
    ] {
        let source = format!("{script}<template>\n  {template}\n</template>\n");
        for mode in MODES {
            let lanes = lanes(&source, "Rows.vue", mode);
            let native = lanes.native.expect("native map");
            assert!(lanes.recorded, "{mode:?} / {template}: not recorded");
            assert_eq!(
                (&native.code, &native.diagnostics),
                lanes
                    .plain
                    .as_ref()
                    .map(|plain| (&plain.code, &plain.diagnostics))
                    .expect("no map"),
                "{mode:?} / {template}"
            );
            let compat = lanes.compat.expect("compatibility map");
            assert_eq!(
                (&native.code, map_text(&native, &source)),
                (&compat.code, map_text(&compat, &source)),
                "{mode:?} / {template}: whole module and map"
            );
            assert_eq!(native, compat, "{mode:?} / {template}");
        }
    }
}

fn map_text(output: &Output, source: &str) -> Vec<String> {
    segments::decode(&output.map)
        .iter()
        .map(|segment| segment.text(&output.code, source))
        .collect()
}
