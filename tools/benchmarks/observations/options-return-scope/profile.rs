//! Scratch same-source Options observer. No parser or output destruction is
//! inside an allocation/instruction window. This is not a shipping binary.
use davinci_harness::{
    alloc::{self, CountingAllocator},
    instruction,
};
use serde_json::json;
use std::hint::black_box;
use vize_l0::{Allocator, SourceRoot, Span};
use vize_l1::embed::{
    EmbedSource,
    syntax::{ProgramOptions, parse_program_once},
};
use vize_l2::framework::vue::OptionsObserver;
use vize_l2::lang::js::{L2IrProducer, ProgramInput, ProgramScope};

#[global_allocator]
static ALLOCATOR: CountingAllocator = CountingAllocator::mimalloc();

#[inline(never)]
fn call<T>(routine: impl FnOnce() -> T) -> T {
    black_box(routine())
}

#[cfg(all(target_os = "linux", target_arch = "x86_64"))]
fn instructions<T>(routine: impl FnOnce() -> T) -> T {
    valgrind_requests::callgrind::start_instrumentation();
    valgrind_requests::callgrind::zero_stats();
    let value = call(routine);
    valgrind_requests::callgrind::stop_instrumentation();
    value
}
#[cfg(not(all(target_os = "linux", target_arch = "x86_64")))]
fn instructions<T>(_: impl FnOnce() -> T) -> T {
    panic!("Linux x86_64 Callgrind only")
}

fn main() {
    alloc::mark_installed();
    let args = std::env::args().collect::<Vec<_>>();
    let source = std::fs::read_to_string(&args[1]).unwrap();
    let mode = &args[2];
    let warm = args[3] == "warm";
    assert_eq!(instruction::requested(), mode == "ir");
    instruction::initialize();
    let arena = Allocator::default();
    let span = Span::new(0, u32::try_from(source.len()).unwrap());
    let syntax = vize_l0::recursion::with_stack_for_script(source.len(), || {
        parse_program_once(
            &arena,
            EmbedSource::authored(&source, span).unwrap(),
            ProgramOptions::module(vize_l0::Lang::Js),
        )
    });
    let block = SourceRoot::new(&source).unwrap().whole_block();
    let once = || {
        let mut producer = L2IrProducer::new(&arena, &source).unwrap();
        let mut observer = OptionsObserver::new();
        producer
            .program_observed(
                ProgramInput::checked(syntax.admitted_program().unwrap(), block, 0).unwrap(),
                ProgramScope::Nested,
                &mut observer,
            )
            .unwrap();
        let facts = observer.finish().unwrap();
        black_box((producer, facts))
    };
    if warm {
        for _ in 0..128 {
            drop(black_box(once()));
        }
    }
    let (value, allocation) = if mode == "alloc" {
        let (value, stats) = alloc::measure_returning(|| call(once));
        (value, Some(stats.unwrap()))
    } else {
        assert_eq!(mode, "ir");
        (instructions(once), None)
    };
    let component = value.1.component().unwrap();
    let span_json = |span: Span| json!([span.start, span.end]);
    let members = component
        .members
        .iter()
        .map(|member| {
            json!({
                "kind":format!("{:?}", member.kind), "name":span_json(member.name),
                "text":source.get(member.name.start as usize..member.name.end as usize).unwrap(),
                "key":span_json(member.key), "owner":span_json(member.owner),
            })
        })
        .collect::<Vec<_>>();
    let keys = component
        .option_keys
        .iter()
        .map(|key| json!({"name":span_json(key.name),"key":span_json(key.key)}))
        .collect::<Vec<_>>();
    let packet = json!({"shape":format!("{:?}",component.shape),"declaration":span_json(component.declaration),"optionKeys":keys,"members":members,"escaped":component.escaped.iter().copied().map(span_json).collect::<Vec<_>>()});
    println!(
        "{}",
        json!({"mode":mode,"warm":warm,"sourceBytes":source.len(),"packet":packet,"completeDebug":format!("{:?}",value.1),"allocation":allocation.map(|stats|json!({"calls":stats.calls,"peakBytesOverStart":stats.peak_bytes_over_start}))})
    );
}
