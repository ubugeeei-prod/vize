#![no_main]

// L1 → L2 lowering fuzz target (Davinci P2-8, TS-20).
//
// Drives the full Davinci template front half with arbitrary UTF-8:
// `vize_ir_l1::markup::parse` (the lossless L1 surface tree, total over
// malformed input by the typed-hole policy) followed by
// `vize_ir_l1_to_l2::lower` (the total L1→L2 lowering — L2 ops or
// diagnostics, never a panic and never a partial-then-abandoned state).
//
// The target asserts more than no-crash, so a logic break surfaces as a
// fuzz finding: the page-order id accounting law (`op_count` equals the
// folio's op count), canonical L2 verifier invariants, lowering side-table id
// resolution, and the L2 folio round-trip law (the canonical `Full`-mode print
// re-parses to the same document) must hold on every input.
//
// The corpus is seeded from the `<template>` blocks of repository .vue
// fixtures by `.x/ci/commands/fuzz/seed-corpus.ts`.
use libfuzzer_sys::fuzz_target;
use vize_shared_lib::dump::{Dump, Mode as DumpMode};
use vize_shared_lib::side_table::SideTable;
use vize_shared_lib::{Allocator, SourceRoot, Span};
use vize_ir_l1::markup::parse;
use vize_ir_l1_to_l2::{Lowered, lower};
use vize_ir_l2::dump::Page as L2Page;
use vize_ir_l2::verify::{Rigor, verify, verify_table};

fuzz_target!(|data: &[u8]| {
    let Ok(source) = std::str::from_utf8(data) else {
        return;
    };
    if u32::try_from(source.len()).is_err() {
        // L1 sources are u32-addressed by contract; libFuzzer's max_len
        // keeps real runs far below this.
        return;
    }
    let allocator = Allocator::new();
    let (tree, errors) = parse(&allocator, source);
    let lowered = lower(&allocator, &tree, &errors);
    assert_fact_spans_resolve(source, &lowered);
    let folio = L2Page::of(&lowered.artifact.root.ops);
    assert_eq!(u64::from(lowered.op_count), folio.op_count());
    assert_eq!(verify(&folio, Rigor::Canonical), vec![]);
    assert_eq!(verify_table(&folio, &lowered.artifact.scopes), vec![]);
    assert_eq!(verify_table(&folio, &lowered.artifact.texts), vec![]);
    assert_eq!(verify_table(&folio, &lowered.artifact.branch_fragments), vec![]);
    assert_eq!(verify_table(&folio, &lowered.artifact.loop_fragments), vec![]);
    let provenance_ids: SideTable<()> = lowered
        .artifact
        .provenance
        .iter()
        .filter_map(|record| record.node.map(|node| (node, ())))
        .collect();
    assert_eq!(verify_table(&folio, &provenance_ids), vec![]);
    let printed = folio.print_to_string(DumpMode::Full);
    let reparsed = L2Page::parse(printed.as_str()).expect("canonical print must re-parse");
    assert_eq!(reparsed, folio);
});

fn assert_fact_spans_resolve(source: &str, lowered: &Lowered<'_>) {
    let root = SourceRoot::new(source).expect("the fuzz target rejects u32-overflowing sources");
    for diagnostic in &lowered.diagnostics {
        assert_span_resolves(root, diagnostic.span, "diagnostic");
    }
    for record in &lowered.artifact.provenance {
        assert_span_resolves(root, record.span, "provenance");
    }
}

fn assert_span_resolves(root: SourceRoot<'_>, span: Span, label: &str) {
    assert!(
        root.contains_span(span),
        "{label} span @{}:{} is not a valid authored UTF-8 range",
        span.start,
        span.end
    );
}
