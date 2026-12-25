//! TS-34 — the Croquis fact groups against their declarative specs.
//!
//! Every artifact is analyzed by production (`analyze_sfc_descriptor`, the
//! `full` options every lint/check consumer uses) with the `UndefinedRefs`
//! input trace armed, then each group's table is compared by exact equality
//! with the naive evaluator of its spec (`vize_semantic::facts::spec`).
//!
//! Planes, each with its scope proof:
//!
//! - the committed battery ([`battery`]) and the P0-2 fixture ladder, with
//!   pinned counts — a move is a rule, extraction or production change;
//! - the committed P2-15 construct matrix (`tests/fixtures/davinci-matrix`,
//!   90 template-only stubs: `Bindings` compares empty tables, and the
//!   `UndefinedRefs` half covers every checked expression);
//! - a corpus shard: `VIZE_DAVINCI_FACT_CORPUS=<dir>[,<dir>…]` sweeps every
//!   `.vue` file below (the per-PR gate is
//!   `tests/tooling/davinci-fact-spec-corpus.test.ts`). An optional
//!   `VIZE_DAVINCI_FACT_CORPUS_WITNESS` adds pinned real-project roots with
//!   positive unused rows; original and witness scopes are printed separately.
//!
//! The `UndefinedRefs` trace is recorded in debug builds only; a release
//! run reports that half as not compared instead of passing it.

mod battery;
mod destructure_census;
mod runner;

mod generic_reads;

use std::path::{Path, PathBuf};

use runner::{Planes, collect_vue_files, run_source};
use vize_semantic::facts::spec::reactivity;

fn matrix_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/fixtures/davinci-matrix")
}

#[test]
fn the_committed_planes_agree_with_the_specs() {
    let mut battery = Planes::default();
    for (name, source) in battery::SOURCES {
        run_source(name, source, &mut battery);
    }
    battery.assert_verdicts("battery");
    if cfg!(debug_assertions) {
        battery
            .unused
            .verdict("unused-bindings", "battery")
            .unwrap();
        // Keep the historical 24 facts, the reactivity battery's
        // `useTemplateRef("el")` handle (its key, not its name, wires
        // `ref="el"`), and separately require the five exact destructured
        // declarations newly visible through authored spans.
        let added = destructure_census::assert_added_pattern_witnesses().unwrap();
        assert_eq!(
            (
                battery.unused.artifacts,
                battery.unused.compared,
                battery.unused.facts
            ),
            (9, 9, 24 + 1 + added)
        );
    }
    eprintln!("{}", battery.scope_lines("battery"));
    // Keep the old 88 bindings and separately require the nested span-only local.
    let added_binding = destructure_census::assert_added_span_only_binding().unwrap();
    assert_census(&battery, (9, 9, 88 + added_binding), (9, 9, 11), "battery");

    let mut ladder = Planes::default();
    for fixture in &davinci_harness::fixtures::LADDER {
        run_source(fixture.name, fixture.source, &mut ladder);
    }
    ladder.assert_verdicts("ladder");
    // Both former candidates are static template refs. This plane exercises
    // absence; the battery and read-channel witness require positive rows.
    assert!(ladder.unused.divergences.is_empty());
    assert_eq!(
        (
            ladder.unused.artifacts,
            ladder.unused.compared,
            ladder.unused.facts
        ),
        if cfg!(debug_assertions) {
            // The normal-script case now has an independent module-read oracle.
            (6, 6, 0)
        } else {
            (6, 0, 0)
        }
    );
    eprintln!("{}", ladder.scope_lines("ladder"));
    assert_census(&ladder, (6, 5, 80), (6, 6, 4), "ladder");

    let mut files = Vec::new();
    collect_vue_files(&matrix_dir(), &mut files).expect("read the P2-15 matrix");
    assert_eq!(files.len(), 90, "the committed P2-15 plane moved");
    let mut matrix = Planes::default();
    for file in &files {
        let source = std::fs::read_to_string(file).expect("matrix stub");
        run_source(
            &vize_carton::cstr!("{}", file.display()),
            &source,
            &mut matrix,
        );
    }
    eprintln!("{}", matrix.scope_lines("matrix plane"));
    assert_census(&matrix, (90, 90, 0), (90, 90, 0), "matrix");
    assert!(
        matrix.bindings.divergences.is_empty()
            && matrix.undefined.divergences.is_empty()
            && matrix.unused.divergences.is_empty()
    );
    for (label, plane) in [
        ("battery", &battery.reactivity),
        ("ladder", &ladder.reactivity),
        ("matrix", &matrix.reactivity),
    ] {
        assert!(
            plane.divergences.is_empty(),
            "{label} reactivity diverged: {:?}",
            plane.divergences
        );
    }
    for (label, plane) in [
        ("battery", &battery.provide),
        ("ladder", &ladder.provide),
        ("matrix", &matrix.provide),
        ("battery-race", &battery.race),
        ("ladder-race", &ladder.race),
        ("matrix-race", &matrix.race),
    ] {
        assert!(
            plane.divergences.is_empty(),
            "{label} reactivity diverged: {:?}",
            plane.divergences
        );
    }
}

#[test]
fn unused_bindings_agree_for_every_read_channel_and_unknown_syntax() {
    let source = r#"<script setup>
import FooBar from './Foo.vue';
import * as UI from './ui';
const vFocus = {};
const color = 'red';
const exposed = 0;
const closure = () => exposed;
defineExpose({ closure });
const unread = 0;
const element = ref(null);
</script>
<template><foo-bar /><UI.Child /><div v-focus ref="element">{{ color }}</div></template>
<style>div { color: v-bind('color'); }</style>"#;
    let mut planes = Planes::default();
    run_source("all-reads.vue", source, &mut planes);
    run_source(
        "unknown.vue",
        "<script setup>const unread = 0;</script><template>{{ broken + }}</template>",
        &mut planes,
    );
    if cfg!(debug_assertions) {
        planes
            .unused
            .verdict("unused-bindings", "read channels")
            .unwrap();
        assert_eq!(
            (
                planes.unused.artifacts,
                planes.unused.compared,
                planes.unused.facts
            ),
            (2, 2, 1)
        );
    }
}

#[test]
fn unused_bindings_require_the_inline_template_view() {
    use vize_compiler_sfc::croquis::{SfcCroquisOptions, analyze_sfc_descriptor};
    use vize_compiler_sfc::{SfcParseOptions, parse_sfc};
    use vize_semantic::facts::{Analysis, AnalysisConsumer, CroquisFacts, Demand, UnusedBindings};

    struct Reader;
    impl AnalysisConsumer for Reader {
        const NAME: &'static str = "test/unused-template-view";
        const DEMAND: Demand = Demand::NONE.with(UnusedBindings::ID);
    }
    let names = |croquis: &vize_semantic::Croquis| {
        let mut facts = CroquisFacts::new(croquis);
        let view = facts.prepare::<Reader>();
        view.get::<UnusedBindings>()
            .unwrap()
            .iter()
            .map(|(name, _)| name.as_str().to_owned())
            .collect::<Vec<_>>()
    };
    let source =
        "<script setup>const used=0; const unused=1;</script><template>{{used}}</template>";
    let descriptor = parse_sfc(source, SfcParseOptions::default()).unwrap();
    let options = SfcCroquisOptions::full().with_unused_bindings();
    let incomplete = analyze_sfc_descriptor(&descriptor, None, options);
    assert_eq!(names(&incomplete).len(), 0);

    let allocator = vize_carton::Allocator::new();
    let (root, errors) = vize_parser::Parser::new(
        &allocator,
        descriptor.template.as_ref().unwrap().content.as_ref(),
    )
    .parse();
    assert_eq!(errors.len(), 0);
    let complete = analyze_sfc_descriptor(&descriptor, Some(&root), options);
    assert_eq!(names(&complete), ["unused"]);

    let script_only = parse_sfc(
        "<script setup>const unused=1;</script>",
        SfcParseOptions::default(),
    )
    .unwrap();
    let known = analyze_sfc_descriptor(&script_only, None, options);
    assert_eq!(names(&known), ["unused"]);
}

#[test]
fn the_lattice_join_matches_the_spec() {
    let matrix = reactivity::join_matrix();
    eprintln!("{}", matrix.scope_line("reactivity", "lattice matrix"));
    matrix
        .verdict("reactivity", "lattice matrix")
        .unwrap_or_else(|message| panic!("{message}"));
    reactivity::kind_table_agrees().unwrap_or_else(|message| panic!("{message}"));
}

#[test]
fn v_for_collection_reads_do_not_supply_unused_fact_witnesses() {
    // Reduced from ant-design-vue's dropdown/demo/arrow.vue: the collection
    // is used even when its only template occurrence is a v-for source.
    let mut planes = Planes::default();
    run_source(
        "v-for-collection.vue",
        "<script setup>const placements = ['top', 'bottom'];</script>\
         <template><div v-for=\"placement in placements\">{{ placement }}</div></template>",
        &mut planes,
    );
    assert_eq!(
        planes.unused.divergences,
        Vec::<vize_carton::CompactString>::new()
    );
    assert_eq!(
        (
            planes.unused.artifacts,
            planes.unused.compared,
            planes.unused.facts
        ),
        if cfg!(debug_assertions) {
            (1, 1, 0)
        } else {
            (1, 0, 0)
        }
    );
}

#[test]
fn collection_reads_preserve_independent_unused_setup_bindings() {
    let mut planes = Planes::default();
    run_source(
        "LoopSource.vue",
        include_str!(
            "../../../../tests/_fixtures/davinci-fact-spec/unused-setup-bindings/LoopSource.vue.txt"
        ),
        &mut planes,
    );
    assert_eq!(
        planes.unused.divergences,
        Vec::<vize_carton::CompactString>::new()
    );
    assert_eq!(
        (
            planes.unused.artifacts,
            planes.unused.compared,
            planes.unused.facts
        ),
        if cfg!(debug_assertions) {
            (1, 1, 2)
        } else {
            (1, 0, 0)
        }
    );
}

#[test]
fn the_corpus_shard_agrees_with_the_specs() {
    let Some(roots) = std::env::var_os("VIZE_DAVINCI_FACT_CORPUS") else {
        eprintln!("VIZE_DAVINCI_FACT_CORPUS unset: committed planes only");
        return;
    };
    let mut shard = corpus_roots(&roots).expect("original corpus roots must be readable");
    eprintln!("{}", shard.scope_lines("corpus originals"));
    if let Some(roots) = std::env::var_os("VIZE_DAVINCI_FACT_CORPUS_WITNESS") {
        let witness = corpus_roots(&roots).expect("witness corpus roots must be readable");
        eprintln!("{}", witness.scope_lines("corpus witnesses"));
        if cfg!(debug_assertions) {
            witness
                .unused
                .verdict("unused-bindings", "corpus witnesses")
                .unwrap();
        }
        shard.absorb(witness);
    }
    eprintln!("{}", shard.scope_lines("corpus shard"));
    shard.assert_verdicts("corpus shard");
    if cfg!(debug_assertions) {
        shard
            .unused
            .verdict("unused-bindings", "corpus shard")
            .unwrap();
    }
    shard
        .reactivity
        .verdict("reactivity", "corpus shard")
        .unwrap_or_else(|message| panic!("{message}"));
    assert!(
        shard.provide.divergences.is_empty(),
        "provide-inject corpus diverged: {:?}",
        shard.provide.divergences
    );
    // The original shard's direct `provide()` / `inject()` calls sit outside
    // the tracker's top-level script-setup shape, so that half compares no
    // rows. `the_provide_inject_spec_agrees_on_a_drawn_sfc` is the comparison.
    shard
        .race
        .verdict("race-conditions", "corpus shard")
        .unwrap_or_else(|message| panic!("{message}"));
}

fn corpus_roots(roots: &std::ffi::OsStr) -> std::io::Result<Planes> {
    let mut files = Vec::new();
    for root in roots.to_string_lossy().split(',') {
        let root = PathBuf::from(root);
        let root = if root.is_relative() && !root.is_dir() {
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../..")
                .join(&root)
        } else {
            root
        };
        if !root.is_dir() {
            return Err(std::io::Error::other(vize_carton::cstr!(
                "VIZE_DAVINCI_FACT_CORPUS must name directories: {}",
                root.display()
            )));
        }
        collect_vue_files(&root, &mut files)?;
    }
    if files.is_empty() {
        return Err(std::io::Error::other("corpus shard found no .vue files"));
    }
    let mut shard = Planes::default();
    for file in &files {
        let Ok(source) = std::fs::read_to_string(file) else {
            shard.bindings.skip("unreadable");
            shard.unused.skip("unreadable");
            shard.undefined.skip("unreadable");
            shard.reactivity.skip("unreadable");
            shard.provide.skip("unreadable");
            shard.race.skip("unreadable");
            continue;
        };
        run_source(
            &vize_carton::cstr!("{}", file.display()),
            &source,
            &mut shard,
        );
    }
    Ok(shard)
}

#[test]
fn the_provide_inject_spec_agrees_on_a_drawn_sfc() {
    let source = "\
<script setup>
const theme = ref('dark')
provide('theme', theme)
const color = inject('theme')
</script>
<template><p>{{ color }}</p></template>
";
    let mut planes = Planes::default();
    run_source("provide.vue", source, &mut planes);
    eprintln!(
        "{}",
        planes.provide.scope_line("provide-inject", "drawn sfc")
    );
    planes
        .provide
        .verdict("provide-inject", "drawn sfc")
        .unwrap_or_else(|message| panic!("{message}"));
}

/// Bindings census is build-independent. `UndefinedRefs` is compared only
/// when the debug trace exists; a release run still counts the artifacts
/// and compares nothing.
fn assert_census(
    planes: &Planes,
    bindings: (u64, u64, u64),
    undefined_debug: (u64, u64, u64),
    what: &str,
) {
    let undefined = if cfg!(debug_assertions) {
        undefined_debug
    } else {
        (undefined_debug.0, 0, 0)
    };
    assert_eq!(
        planes.census(),
        (bindings, undefined),
        "{what} census moved: re-pin deliberately (see the P4-3a record)"
    );
}

/// A `useTemplateRef` handle is classified by the origin of the callee's
/// binding in both the production relation and the spec, so a local alias
/// spelled `useTemplateRef` and a non-Vue import stay ordinary refs. A renamed
/// Vue import is outside the spec's scope (`vue-import-alias`); the drawer
/// unit tests pin it.
#[test]
fn template_ref_handles_resolve_by_binding_origin_in_both_relations() {
    let cases: [(&str, &str, u64); 3] = [
        (
            "local-alias.vue",
            "<script setup lang=\"ts\">\nimport { ref } from \"vue\";\nconst useTemplateRef = ref;\nconst el = useTemplateRef(null);\n</script>\n<template><div ref=\"el\"></div></template>\n",
            0,
        ),
        (
            "helper-import.vue",
            "<script setup lang=\"ts\">\nimport { useTemplateRef } from \"./helpers\";\nconst el = useTemplateRef(\"el\");\n</script>\n<template><div ref=\"el\"></div></template>\n",
            0,
        ),
        (
            "vue-direct.vue",
            "<script setup lang=\"ts\">\nimport { useTemplateRef } from \"vue\";\nconst el = useTemplateRef(\"el\");\n</script>\n<template><div ref=\"el\"></div></template>\n",
            1,
        ),
    ];
    for (name, source, unused) in cases {
        let mut planes = Planes::default();
        run_source(name, source, &mut planes);
        if cfg!(debug_assertions) {
            // Some cases pin absence, so check agreement row by row rather
            // than the suite verdict, which refuses an all-empty run.
            assert!(
                planes.unused.divergences.is_empty(),
                "{name}: {:?}",
                planes.unused.divergences
            );
            assert_eq!(
                (planes.unused.compared, planes.unused.facts),
                (1, unused),
                "{name}: skipped {:?}",
                planes.unused.skipped
            );
        }
    }
}
