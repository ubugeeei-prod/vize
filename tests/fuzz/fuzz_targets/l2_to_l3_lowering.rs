#![no_main]

// L2 -> L3 lowering fuzz target (Davinci P3-3, TS-20).
//
// This extends the L1 -> L2 totality target through the Impeto bridge. Arbitrary
// UTF-8 must produce either a verified L3 program and partition facts or typed
// diagnostics from earlier stages; it must not panic. When L3 is emitted, the
// canonical Dump print must re-parse exactly. P3-10 placement annotation must
// verify, leave the graph page byte-identical, and round-trip its own page;
// O3 extraction must do the same and keep the partition export current.
use libfuzzer_sys::fuzz_target;
use vize_shared_lib::dump::remarks::RemarkLog;
use vize_shared_lib::dump::{Dump, Mode as DumpMode};
use vize_shared_lib::pass::RemarkCollector;
use vize_shared_lib::{Allocator, SourceRoot, Span};
use vize_ir_l1::markup::parse;
use vize_ir_l1_to_l2::lower as lower_l1_to_l2;
use vize_ir_l2_to_l3::{Lowered, PartitionKind, lower as lower_l2_to_l3};
use vize_ir_l3::dump::Page as L3Page;
use vize_ir_l3::extract::OptTier;
use vize_ir_l3::extract::dump::Page as ExtractionPage;
use vize_ir_l3::optimize::optimize;
use vize_ir_l3::placement::annotate;
use vize_ir_l3::placement::dump::Page as PlacementPage;
use vize_ir_l3::verify::verify;

fuzz_target!(|data: &[u8]| {
    let Ok(source) = std::str::from_utf8(data) else {
        return;
    };
    if u32::try_from(source.len()).is_err() {
        return;
    }

    let allocator = Allocator::new();
    let root = SourceRoot::new(source).expect("the fuzz target rejects u32-overflowing sources");
    let (tree, errors) = parse(&allocator, source);
    let s2 = lower_l1_to_l2(&allocator, &tree, &errors);
    let mut lowered = lower_l2_to_l3(&allocator, &s2.artifact.root);

    assert_eq!(verify(&lowered.l3ir), vec![]);
    assert_spans_resolve(root, &lowered);
    assert_partition_matches_program(&lowered);

    let folio = L3Page::of(&lowered.l3ir);
    let printed = folio.print_to_string(DumpMode::Full);
    let reparsed = L3Page::parse(printed.as_str()).expect("canonical print must re-parse");
    assert_eq!(reparsed, folio);

    annotate(&mut lowered.l3ir);
    assert_eq!(verify(&lowered.l3ir), vec![]);
    assert_eq!(L3Page::of(&lowered.l3ir), folio);
    assert_partition_matches_program(&lowered);
    let placements = PlacementPage::of(&lowered.l3ir);
    let printed = placements.print_to_string(DumpMode::Full);
    assert_eq!(PlacementPage::parse(printed.as_str()), Ok(placements));

    // P3-10 extraction at the largest tier commits a verified plan, keeps the
    // graph and the partition export exact, and reports a round-tripping page.
    let mut collector = RemarkCollector::new();
    let extraction = optimize(&mut lowered.l3ir, OptTier::O3, &mut collector)
        .expect("the optimization pipeline is closed");
    assert_eq!(verify(&lowered.l3ir), vec![]);
    assert_eq!(L3Page::of(&lowered.l3ir), folio);
    assert_eq!(lowered.partition.stale(&lowered.l3ir), None);
    let report = ExtractionPage::of(&extraction);
    let printed = report.print_to_string(DumpMode::Full);
    assert_eq!(ExtractionPage::parse(printed.as_str()), Ok(report));
    let remarks = RemarkLog::new(collector.finish());
    assert_eq!(remarks.remarks.len(), extraction.decisions.len());
    let printed = remarks.print_to_string(DumpMode::Full);
    assert_eq!(RemarkLog::parse(printed.as_str()), Ok(remarks));
});

fn assert_spans_resolve(root: SourceRoot<'_>, lowered: &Lowered<'_>) {
    for region in &lowered.l3ir.regions {
        assert_span_resolves(root, region.span, "region");
    }
    for op in &lowered.l3ir.ops {
        assert_span_resolves(root, op.span, "op");
    }
    for effect in &lowered.l3ir.effects {
        assert_span_resolves(root, effect.span, "effect");
    }
    for fact in &lowered.partition.ops {
        assert_span_resolves(root, fact.span, "partition");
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

fn assert_partition_matches_program(lowered: &Lowered<'_>) {
    assert_eq!(lowered.partition.ops.len(), lowered.l3ir.ops.len());
    for (op, fact) in lowered.l3ir.ops.iter().zip(lowered.partition.ops.iter()) {
        assert_eq!(fact.op, op.id);
        assert_eq!(fact.span, op.span);
        assert_eq!(fact.kind == PartitionKind::Dynamic, op.effect.is_some());
    }
}
