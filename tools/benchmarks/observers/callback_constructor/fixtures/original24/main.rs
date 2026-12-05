//! Auxiliary actual public API observer; copied identically into exact sources.
#[path = "callback_constructor_observer/catalog.rs"]
mod catalog;
#[path = "callback_constructor_observer/probe.rs"]
mod probe;
#[path = "callback_constructor_observer/trace.rs"]
mod trace;
#[path = "callback_constructor_observer/traffic.rs"]
mod traffic;

use catalog::Case;
use probe::{Sink, Summary};
use serde_json::{Value, json};
use std::{hint::black_box, path::Path, time::Instant};
use vize_l0::Allocator;
use vize_patina::{
    LintContext,
    ir::TemplateSyntax,
    markup::{MarkupContext, MarkupDocument, MarkupRule, MarkupRules},
};

fn common(command: &str, case: &Case, operation: &str, witness: &Value) -> Value {
    let corrected = !witness["plan"]["functional_correction_modes"]
        .as_array()
        .expect("correction modes")
        .is_empty();
    json!({"schema":1,"observer":"callback-constructor","command":command,"case_id":case.id,
        "operation":operation,"pointer_bits":usize::BITS,"allocator":traffic::ALLOCATOR_NAME,
        "instrumented":traffic::INSTRUMENTED,"plan":witness["plan"],
        "capture_status":witness["status"],"capture_parity":witness["parity"],
        "comparable":operation=="construct"||!corrected,
        "comparability":if operation=="callbacks"&&corrected {"non-comparable-functional-correction"}else{"same-work"},
        "actual_markup_rules_bytes":std::mem::size_of::<MarkupRules<'_>>()})
}

fn ns(start: Instant) -> u64 {
    let value = u64::try_from(start.elapsed().as_nanos()).expect("bounded duration");
    assert!(value > 0);
    value
}

fn check_batch(batch: &MarkupRules<'_>, case: &Case, entries: usize, witness: &Value) {
    assert_eq!(batch.is_empty(), entries == 0);
    assert_eq!(
        batch.requires_original_element_syntax(),
        case.original_element && entries != 0
    );
    assert_eq!(
        batch.requires_original_listener_syntax(),
        case.original_listener && entries != 0
    );
    let total = witness["plan"]["total_memberships"]
        .as_u64()
        .expect("declared memberships");
    let conditionals = witness["plan"]["bucket_lengths"]
        .get(5)
        .and_then(Value::as_u64)
        .expect("conditional count");
    let expected = if total == 0 {
        "Document"
    } else if conditionals == 0 {
        "Batch"
    } else {
        "BatchWithConditionals"
    };
    assert_eq!(format!("{:?}", batch.traversal()), expected);
}

fn expected(witness: &Value) -> Summary {
    // Complete capture remains the oracle, including a retained independent
    // reference mismatch for the old missing Batch element callbacks.
    serde_json::from_value(witness["observed"].clone()).expect("actual complete capture summary")
}

fn observe(case: &Case, operation: &str, witness: &Value) -> Value {
    let sink = Sink::default();
    let pool = probe::pool(case, &sink);
    let ids = probe::entries(pool.len(), case.repeat_first_instance);
    let ranked = probe::ranked(&pool, &ids);
    let mut result = common("observe", case, operation, witness);
    let iterations = case.iterations(operation);
    if operation == "construct" {
        // This is the first MarkupRules::new in this process. Its full value
        // stays alive through the counter snapshot and elapsed-time read.
        let start = Instant::now();
        let (batch, cold_metrics) = traffic::window(|| MarkupRules::new(black_box(&ranked)));
        let cold_ns = ns(start);
        black_box(&batch);
        check_batch(&batch, case, ranked.len(), witness);
        drop(batch);
        for _ in 0..case.warmups {
            let batch = MarkupRules::new(black_box(&ranked));
            black_box(&batch);
            drop(batch);
        }
        let start = Instant::now();
        let ((), warm_metrics) = traffic::window(|| {
            for _ in 0..iterations {
                let batch = MarkupRules::new(black_box(&ranked));
                black_box(&batch);
                drop(batch);
            }
        });
        let warm_ns = ns(start);
        result["cold"] = json!({"elapsed_ns":cold_ns,"calls":cold_metrics.calls,
            "peak_bytes_over_start":cold_metrics.peak_bytes_over_start,"live_bytes_change":cold_metrics.live_bytes_change});
        result["warm"] = json!({"iterations":iterations,"elapsed_ns":warm_ns,"calls":warm_metrics.calls,
            "peak_bytes_over_start":warm_metrics.peak_bytes_over_start,"live_bytes_change":warm_metrics.live_bytes_change});
    } else {
        let arena = Allocator::new();
        let (root, errors) = vize_armature::Parser::new(&arena, probe::SOURCE).parse();
        assert!(errors.is_empty(), "fixture parse: {errors:?}");
        let document = MarkupDocument::new(&root, TemplateSyntax::Vue);
        let batch = MarkupRules::new(&ranked);
        check_batch(&batch, case, ranked.len(), witness);
        let mut lint = LintContext::new(&arena, probe::SOURCE, "CallbackObserver.vue");
        let mut ctx = MarkupContext::new(&mut lint, &document);
        // No complete trace vector is populated in this process; each real
        // callback performs only a fixed count/checksum consumer.
        let mut run = || {
            sink.summary.set(Summary::default());
            document.visit_with(black_box(&batch), black_box(&mut ctx));
            black_box(sink.summary.get())
        };
        let expect = expected(witness);
        let start = Instant::now();
        let (cold, cold_metrics) = traffic::window(&mut run);
        let cold_ns = ns(start);
        assert_eq!(cold, expect);
        for _ in 0..case.warmups {
            assert_eq!(run(), expect);
        }
        let start = Instant::now();
        let (warm, warm_metrics) = traffic::window(|| {
            let mut aggregate = Summary::default();
            for _ in 0..iterations {
                let value = run();
                aggregate.count += value.count;
                aggregate.checksum = aggregate.checksum.wrapping_add(value.checksum);
            }
            black_box(aggregate)
        });
        let warm_ns = ns(start);
        assert_eq!(
            warm,
            Summary {
                count: expect.count * iterations,
                checksum: expect.checksum.wrapping_mul(iterations as u32)
            }
        );
        assert!(lint.diagnostics().is_empty());
        assert!(sink.events.borrow().is_empty());
        result["cold"] = json!({"elapsed_ns":cold_ns,"summary":cold,"calls":cold_metrics.calls,
            "peak_bytes_over_start":cold_metrics.peak_bytes_over_start,"live_bytes_change":cold_metrics.live_bytes_change});
        result["warm"] = json!({"iterations":iterations,"elapsed_ns":warm_ns,"summary":warm,"calls":warm_metrics.calls,
            "peak_bytes_over_start":warm_metrics.peak_bytes_over_start,"live_bytes_change":warm_metrics.live_bytes_change});
    }
    result
}

fn memory(case: &Case, operation: &str, witness: &Value) -> Value {
    let sink = Sink::default();
    let pool = probe::pool(case, &sink);
    let ids = probe::entries(pool.len(), case.repeat_first_instance);
    let ranked = probe::ranked(&pool, &ids);
    let mut result = common("memory", case, operation, witness);
    let mut summary = Summary::default();
    if operation == "construct" {
        for _ in 0..16 {
            let batch = MarkupRules::new(black_box(&ranked));
            black_box(&batch);
            drop(batch);
        }
    } else {
        let arena = Allocator::new();
        let (root, errors) = vize_armature::Parser::new(&arena, probe::SOURCE).parse();
        assert!(errors.is_empty(), "fixture parse: {errors:?}");
        let document = MarkupDocument::new(&root, TemplateSyntax::Vue);
        let batch = MarkupRules::new(&ranked);
        let mut lint = LintContext::new(&arena, probe::SOURCE, "CallbackObserver.vue");
        let mut ctx = MarkupContext::new(&mut lint, &document);
        let expect = expected(witness);
        for _ in 0..16 {
            sink.summary.set(Summary::default());
            document.visit_with(black_box(&batch), black_box(&mut ctx));
            let value = black_box(sink.summary.get());
            assert_eq!(value, expect);
            summary.count += value.count;
            summary.checksum = summary.checksum.wrapping_add(value.checksum);
        }
        assert!(lint.diagnostics().is_empty());
        assert!(sink.events.borrow().is_empty());
    }
    result["iterations"] = json!(16);
    result["summary"] = json!(summary);
    result
}

fn main() {
    traffic::initialize();
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    let command = args
        .first()
        .and_then(|v| v.to_str())
        .expect("command required");
    let catalog = catalog::catalog();
    if command == "list" {
        assert_eq!(args.len(), 1);
        println!(
            "{}",
            json!({"schema":1,"observer":"callback-constructor","command":"list",
            "pointer_bits":usize::BITS,"cases":catalog.iter().map(trace::plan).collect::<Vec<_>>()})
        );
        return;
    }
    let id = args.get(1).and_then(|v| v.to_str()).expect("case required");
    let case = catalog
        .iter()
        .find(|case| case.id == id)
        .expect("known case required");
    let result = match command {
        "capture" => {
            assert_eq!(args.len(), 3);
            trace::capture(case, Path::new(args.get(2).expect("capture destination")))
        }
        "observe" | "memory" => {
            assert_eq!(args.len(), 4);
            let operation = args
                .get(2)
                .and_then(|v| v.to_str())
                .expect("operation required");
            assert!(matches!(operation, "construct" | "callbacks"));
            let witness = trace::load(case, Path::new(args.get(3).expect("witness directory")));
            if command == "observe" {
                observe(case, operation, &witness)
            } else {
                memory(case, operation, &witness)
            }
        }
        _ => panic!("unknown command"),
    };
    println!("{result}");
    // A classified preexisting gap is retained evidence, never functional green.
    if command == "capture" && result["parity"] != true {
        std::process::exit(2);
    }
}
