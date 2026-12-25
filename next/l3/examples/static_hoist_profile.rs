//! Optimized A/B replay: separate L2+L3 walks versus the shared L3-2 walk.
//! Build the same source with/without `static-hoist-decisions`, then alternate
//! the resulting executables. Parsing, lowering and owner validation are untimed.

#![expect(
    clippy::expect_used,
    reason = "benchmark input and artifacts are fixed and checked"
)]

use core::hint::black_box;
use std::time::Instant;
use vize_ir_l2::artifact::L2Template;
use vize_ir_l3::decision::{build_decisions, policy::TargetPolicy};
use vize_shared_lib::Allocator;

fn main() {
    let iterations = std::env::args()
        .nth(1)
        .map_or(20_000, |value| value.parse().expect("iterations"));
    let arena = Allocator::default();
    let sources = [
        "<div id='a'><span>one</span><i class='x'>two</i></div>",
        "<div id='a'>{{ value }}<span :title='title'>x</span></div>",
        "<svg><g id='a'><rect :width='100'/></g><foreignObject><Comp id='a'/></foreignObject></svg>",
        "<div><p v-if='ok' id='a'>one</p><p v-else>two</p><i v-for='x in xs'>{{ x }}</i></div>",
        "<Comp id='a'><template #default><span :id='1'>text</span></template></Comp>",
        "<div><slot name='a' :x='1'/><slot :name='name'/><p ref='el'/><!--keep--></div>",
        "<div :id='(x) => x.name'><i .ref='1'/><i :class.attr='1'/></div>",
    ];
    let artifacts: Vec<_> = sources
        .iter()
        .map(|source| {
            let (surface, errors) = vize_ir_l1::markup::parse(&arena, source);
            let mut lower = vize_ir_l1_to_l2::lower(&arena, &surface, &errors);
            let _ = vize_ir_l1_to_l2::pass::run_transform(
                &mut lower,
                &mut vize_shared_lib::pass::NoObserver,
            );
            L2Template::try_new(lower.artifact).expect("canonical profile artifact")
        })
        .collect();
    for artifact in &artifacts {
        black_box(analyze(artifact));
    }
    let start = Instant::now();
    let mut checksum = 0usize;
    for _ in 0..iterations {
        for artifact in &artifacts {
            checksum = checksum.wrapping_add(black_box(analyze(black_box(artifact))));
        }
    }
    println!(
        "{{\"feature\":{},\"iterations\":{iterations},\"inputs\":{},\"nodes\":{},\"checksum\":{checksum},\"nanoseconds\":{}}}",
        cfg!(feature = "static-hoist-decisions"),
        artifacts.len(),
        artifacts.iter().map(L2Template::node_count).sum::<u32>(),
        start.elapsed().as_nanos()
    );
}

fn analyze(artifact: &L2Template<'_>) -> usize {
    let analysis = build_decisions(artifact, TargetPolicy::Dom).expect("complete decisions");
    #[cfg(feature = "static-hoist-decisions")]
    let owners = analysis.tables().static_owners.len();
    #[cfg(not(feature = "static-hoist-decisions"))]
    let owners = vize_ir_l2::analysis::static_facts::run(
        artifact.root(),
        artifact.node_count(),
        &mut vize_ir_l2::provenance::NoProvenance,
    )
    .len();
    black_box((analysis.tables().nodes.len(), owners));
    owners + analysis.tables().nodes.len()
}
