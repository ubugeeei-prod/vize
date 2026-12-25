//! Build first, then measure without concurrent compilation:
//! `cargo build --profile ci-opt -p vize_ir_l3 --example verify_regions`
//! `target/ci-opt/examples/verify_regions deep 4096 100`
//! Measures verification and result destruction; graph construction is excluded.

use std::hint::black_box;
use std::time::Instant;

use davinci_harness::alloc::CountingAllocator;
use davinci_harness::alloc::{mark_installed, measure};
use vize_ir_l3::op::{L3Ir, Op, OpId, OpKind, Phase, Region, RegionId};
use vize_ir_l3::verify::verify;
use vize_shared_lib::{Allocator, Span};

#[global_allocator]
static ALLOCATOR: CountingAllocator = CountingAllocator::mimalloc();

const MAX_REGIONS: u32 = 100_000;

fn main() -> Result<(), &'static str> {
    let mut args = std::env::args().skip(1);
    let deep = match args.next().as_deref() {
        Some("deep") => true,
        Some("wide") => false,
        _ => return Err("expected deep or wide"),
    };
    let count: u32 = args
        .next()
        .ok_or("regions")?
        .parse()
        .map_err(|_| "regions")?;
    let rounds: u32 = args.next().ok_or("rounds")?.parse().map_err(|_| "rounds")?;
    if count == 0 || count > MAX_REGIONS || rounds == 0 {
        return Err("requires 1..=100000 regions and nonzero rounds");
    }
    let arena = Allocator::default();
    let mut program = L3Ir::new(&arena, Phase::Built);
    let span = Span::new(0, 100);
    program.push_region(Region::root(span));
    for index in 1..count {
        let parent = if deep {
            RegionId::new(index - 1)
        } else {
            RegionId::ROOT
        };
        let owner = OpId::new(index - 1);
        program.push_op(Op::new(owner, OpKind::If, parent, span));
        program.push_region(Region::child(RegionId::new(index), parent, owner, span));
    }
    if !verify(&program).is_empty() {
        return Err("invalid benchmark graph");
    }
    mark_installed();
    let metrics = measure(|| drop(black_box(verify(black_box(&program)))));
    let start = Instant::now();
    for _ in 0..rounds {
        drop(black_box(verify(black_box(&program))));
    }
    let ns = start.elapsed().as_nanos() / u128::from(rounds);
    let metrics = metrics.ok_or("allocator was not installed")?;
    println!(
        "shape={} regions={count} rounds={rounds} ns={ns} allocs={} peak_bytes={}",
        if deep { "deep" } else { "wide" },
        metrics.calls,
        metrics.peak_bytes_over_start,
    );
    Ok(())
}
