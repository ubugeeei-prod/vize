//! TS-20 for the pug dialect (Davinci P4-12c): the pug → Vue-template
//! desugaring and the L2 lowering behind it.
//!
//! - **Oracle.** Every matrix fixture derives exactly the committed
//!   `.html`, which `tests/tooling/davinci-pug-oracle.test.ts` proves is
//!   the pinned `pug@3.0.4` rendering; every refused fixture reports
//!   exactly its committed diagnostics (`VIZE_PUG_BLESS=1` rewrites them).
//! - **Totality.** Every fixture and every prefix/suffix truncation lowers
//!   through `lower_pug` with the Vue lowering's soundness laws holding on
//!   the derived template and every diagnostic inside the authored pug.
//! - **Provenance.** Derived-template spans map back onto authored pug.

#![expect(
    clippy::expect_used,
    clippy::string_slice,
    clippy::unwrap_used,
    reason = "tests assert by panicking"
)]
#![expect(
    clippy::disallowed_types,
    reason = "test fixtures and insta snapshots use std strings and format"
)]

use crate::support;

use std::fmt::Write as _;
use std::path::PathBuf;

use support::assert_sound;
use vize_ir_l1::markup::pug::parse_pug;
use vize_ir_l1_to_l2::lower::pug::{derive_template_source, lower_pug};
use vize_shared_lib::{Allocator, Span};

fn fixtures(dir: &str) -> Vec<(String, String, PathBuf)> {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/_fixtures/davinci-pug")
        .join(dir);
    let mut paths: Vec<_> = std::fs::read_dir(&root)
        .expect("pug fixture directory")
        .map(|entry| entry.expect("entry").path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "pug"))
        .collect();
    paths.sort();
    paths
        .into_iter()
        .map(|path| {
            let name = path.file_stem().unwrap().to_string_lossy().into_owned();
            (name, std::fs::read_to_string(&path).expect("fixture"), path)
        })
        .collect()
}

#[test]
fn every_matrix_fixture_derives_the_pinned_pug_html() {
    let matrix = fixtures("matrix");
    assert_eq!(matrix.len(), 33);
    for (name, source, path) in &matrix {
        let expected = std::fs::read_to_string(path.with_extension("html")).expect("html");
        let derived = derive_template_source(source);
        assert!(
            derived.diagnostics.is_empty(),
            "{name}: {:?}",
            derived.diagnostics
        );
        assert_eq!(
            derived.html.as_str(),
            expected,
            "{name}: derived template drifted"
        );
        assert_eq!(
            derived.map.html_len() as usize,
            derived.html.len(),
            "{name}: map coverage"
        );
    }
}

fn render_diagnostics(source: &str) -> String {
    let derived = derive_template_source(source);
    let mut out = String::new();
    for diagnostic in &derived.diagnostics {
        let span = diagnostic.span;
        let text = source
            .get(span.start as usize..span.end as usize)
            .unwrap_or("<oob>");
        let _ = writeln!(
            out,
            "{}..{} {:?} {:?} — {}",
            span.start, span.end, diagnostic.stage, text, diagnostic.message
        );
    }
    out
}

#[test]
fn every_refused_fixture_reports_its_exact_diagnostics() {
    let refused = fixtures("refused");
    assert_eq!(refused.len(), 14);
    let bless = std::env::var("VIZE_PUG_BLESS").is_ok_and(|value| value == "1");
    for (name, source, path) in &refused {
        let actual = render_diagnostics(source);
        assert!(!actual.is_empty(), "{name} must be refused");
        let target = path.with_extension("diagnostics");
        if bless {
            std::fs::write(&target, &actual).expect("bless");
        }
        let expected = std::fs::read_to_string(&target).expect("committed diagnostics");
        assert_eq!(actual, expected, "{name}: diagnostics drifted");
    }
}

/// `lower_pug` on one input: total, sound on the derived template, and
/// every diagnostic inside the authored pug.
fn assert_pug_sound(source: &str, context: &str) {
    let allocator = Allocator::new();
    let (tree, errors) = parse_pug(&allocator, source);
    let lowered = lower_pug(&allocator, &tree, &errors);
    assert_eq!(lowered.html, lowered.template.html.as_str(), "{context}");
    for diagnostic in &lowered.diagnostics {
        let Span { start, end } = diagnostic.span;
        assert!(
            start <= end && end as usize <= source.len(),
            "{context}: {diagnostic:?}"
        );
    }
    assert_sound(lowered.html, context);
}

#[test]
fn lowering_is_total_over_every_fixture_and_truncation() {
    let all: Vec<_> = fixtures("matrix")
        .into_iter()
        .chain(fixtures("refused"))
        .collect();
    for (name, source, _) in &all {
        assert_pug_sound(source, name);
        for (at, _) in source.char_indices() {
            assert_pug_sound(&source[..at], name);
            assert_pug_sound(&source[at..], name);
        }
    }
}

#[test]
fn derived_spans_map_back_to_authored_pug() {
    let source = "div\n  p(title=\"hello\") Hi {{ name }}\n";
    let derived = derive_template_source(source);
    assert_eq!(
        derived.html.as_str(),
        "<div><p title=\"hello\">Hi {{ name }}</p></div>"
    );
    for needle in ["hello", "Hi {{ name }}", "p", "div"] {
        let html_at = derived.html.find(needle).unwrap() as u32;
        let pug_at = source.find(needle).unwrap() as u32;
        let span = derived
            .map
            .to_pug(Span::new(html_at, html_at + needle.len() as u32));
        assert_eq!(
            span,
            Span::new(pug_at, pug_at + needle.len() as u32),
            "{needle}"
        );
    }
}

#[test]
fn vue_lowering_diagnostics_arrive_in_pug_coordinates() {
    let source = "div\n  p(v-else) orphan\n";
    let allocator = Allocator::new();
    let (tree, errors) = parse_pug(&allocator, source);
    let lowered = lower_pug(&allocator, &tree, &errors);
    assert!(lowered.template.diagnostics.is_empty());
    let mapped: Vec<_> = lowered
        .diagnostics
        .iter()
        .map(|d| {
            (
                &source[d.span.start as usize..d.span.end as usize],
                d.message.as_str(),
            )
        })
        .collect();
    assert_eq!(
        mapped,
        [("v-else", "v-else/v-else-if has no adjacent v-if.")],
        "the Vue lowering's diagnostic lands on the authored pug attribute"
    );
}

#[test]
fn mixin_errors_land_on_the_construct_pug_rejects() {
    let cases = [
        (
            "+missing\n",
            "0..8 Semantic \"+missing\" — pug mixin `missing` is not defined before this call\n",
        ),
        (
            "block\n",
            "0..0 Surface \"\" — Anonymous blocks are not allowed unless they are part of a \
             mixin.\n",
        ),
        (
            "mixin empty\np x\n",
            "0..11 Semantic \"mixin empty\" — Mixin empty declared without body\n",
        ),
        (
            "mixin m\n  +m\n+m\n",
            "10..12 Semantic \"+m\" — pug mixin calls nest too deeply to expand at build time\n",
        ),
        (
            "- var a = {x: 1}\ndiv&attributes(a)&attributes({y: 2})\n",
            "20..34 Semantic \"&attributes(a)\" — pug `&attributes` cannot be evaluated at build \
             time: pug_merge would modify the first object in place (use `v-bind` for component \
             state)\n",
        ),
        (
            "mixin m\n  p= block\n+m\n  i\n",
            "13..18 Semantic \"block\" — pug code cannot be evaluated at build time: it holds a \
             mixin `block` function, whose text is pug's generated code (use `{{ … }}` for \
             component state)\n",
        ),
        // An uncalled mixin is only syntax-checked, as pug drops it.
        ("mixin unused\n  p= notDefined.foo\np ok\n", ""),
    ];
    for (source, expected) in cases {
        assert_eq!(render_diagnostics(source), expected, "{source}");
    }
}

/// Reads includes from disk, resolved as pug-load resolves them.
struct FileIncludes;

impl vize_ir_l1_to_l2::lower::pug::PugIncludes for FileIncludes {
    fn read(
        &mut self,
        from: &str,
        path: &str,
    ) -> Result<(vize_shared_lib::String, vize_shared_lib::String), vize_shared_lib::String> {
        let resolved = std::path::Path::new(from).parent().unwrap().join(path);
        std::fs::read_to_string(&resolved)
            .map(|content| {
                (
                    resolved.to_string_lossy().as_ref().into(),
                    content.as_str().into(),
                )
            })
            .map_err(|error| error.to_string().as_str().into())
    }
}

#[test]
fn include_fixtures_derive_the_pinned_pug_html_and_report_their_files() {
    let includes = fixtures("includes");
    assert_eq!(includes.len(), 1);
    for (name, source, path) in &includes {
        let expected = std::fs::read_to_string(path.with_extension("html")).expect("html");
        let derived = vize_ir_l1_to_l2::lower::pug::derive_template_source_including(
            source,
            vize_ir_l1_to_l2::lower::pug::PugRendering::Pug,
            path.to_str().unwrap(),
            &mut FileIncludes,
        );
        assert!(
            derived.diagnostics.is_empty(),
            "{name}: {:?}",
            derived.diagnostics
        );
        assert_eq!(derived.html.as_str(), expected, "{name}");
        assert_eq!(derived.map.html_len() as usize, derived.html.len());
        let root = path.parent().unwrap();
        let read: Vec<_> = derived
            .dependencies
            .iter()
            .map(|file| {
                std::path::Path::new(file.as_str())
                    .strip_prefix(root)
                    .unwrap()
                    .to_string_lossy()
                    .into_owned()
            })
            .collect();
        assert_eq!(
            read,
            [
                "partials/header.pug",
                "partials/nested/logo.pug",
                "partials/card.pug",
                "partials/list.pug",
                "partials/note.txt",
            ],
            "{name}"
        );
    }
    // Every byte an included file adds maps to the directive that read it.
    let (_, source, path) = &includes[0];
    let derived = vize_ir_l1_to_l2::lower::pug::derive_template_source_including(
        source,
        vize_ir_l1_to_l2::lower::pug::PugRendering::Pug,
        path.to_str().unwrap(),
        &mut FileIncludes,
    );
    let at = derived.html.find("/logo.svg").unwrap() as u32;
    let span = derived.map.to_pug(Span::new(at, at + 9));
    assert_eq!(
        &source[span.start as usize..span.end as usize],
        "include partials/header.pug"
    );
}

#[test]
fn includes_without_a_reader_stay_refused() {
    assert_eq!(
        render_diagnostics("include a.pug\n"),
        "0..13 Semantic \"include a.pug\" — pug `include` is not supported in Vue templates: it \
         links other pug files at build time\n"
    );
}

mod include_cycles;

mod include_limits;
