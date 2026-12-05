//! Auxiliary observer copied identically into both exact production checkouts.
//! Fixture generation, registry construction and retained TSRX preparation are
//! outside the measured Linter API windows. Normal builds use System; the
//! opt-in example-only cfg selects the existing counting mimalloc wrapper.

#[path = "markup_reuse_observer/cases.rs"]
mod cases;
#[path = "markup_reuse_observer/probes.rs"]
mod probes;
#[path = "markup_reuse_observer/traffic.rs"]
mod traffic;

use cases::{Case, Lane, Registry, Shape};
use serde::Serialize;
use serde_json::{Value, json};
use std::{fs, hint::black_box, path::Path, time::Instant};
use vize_l0::Allocator;
use vize_l1_to_l2::lower::tsrx::{RegionLowering, with_prepared};
use vize_patina::{JsxLang, LintResult, Severity};

#[derive(Serialize)]
struct Route {
    parser_clean: bool,
    roots: usize,
    admitted_roots: usize,
    refused_roots: usize,
    regions: usize,
    tsrx_state: &'static str,
}

fn route(case: &Case, source: &str) -> Route {
    match case.lane {
        Lane::Jsx | Lane::Tsx => {
            let arena = Allocator::new();
            let parser = oxc_allocator::Allocator::default();
            let lang = if case.lane == Lane::Jsx {
                JsxLang::Jsx
            } else {
                JsxLang::Tsx
            };
            let parsed = vize_atelier_jsx::parse_module(&parser, source, lang);
            let lowered = vize_atelier_jsx::lower_source(&arena, &parser, source, lang);
            let roots = lowered.roots.len();
            let admitted = lowered.roots.iter().filter(|root| root.l2.is_ok()).count();
            let result = Route {
                parser_clean: parsed.diagnostics.is_empty(),
                roots,
                admitted_roots: admitted,
                refused_roots: roots - admitted,
                regions: 0,
                tsrx_state: "not-tsrx",
            };
            match case.shape {
                Shape::Positive => {
                    assert!(result.parser_clean);
                    assert_eq!(roots, case.rows);
                    assert_eq!(admitted, case.rows);
                }
                Shape::RefusedRoot => {
                    assert!(result.parser_clean);
                    assert_eq!(roots, case.rows);
                    assert_eq!(admitted, 0);
                }
                Shape::Zero => {
                    assert!(result.parser_clean);
                    assert_eq!(roots, 0);
                }
                Shape::Syntax => {
                    assert!(!result.parser_clean);
                    assert_eq!(roots, 0);
                }
                Shape::RefusedRegion => panic!("TSRX-only fixture registered as JSX"),
            }
            result
        }
        Lane::Tsrx | Lane::PreparedTsrx => with_prepared(source, |prepared| {
            let (regions, state) = match prepared.regions() {
                RegionLowering::Ready(artifacts) => (artifacts.regions().len(), "ready"),
                RegionLowering::Syntax => (0, "syntax"),
                RegionLowering::Refused(issues) => {
                    assert!(!issues.is_empty());
                    (0, "refused")
                }
            };
            let result = Route {
                parser_clean: prepared.module().is_clean(),
                roots: 0,
                admitted_roots: 0,
                refused_roots: 0,
                regions,
                tsrx_state: state,
            };
            match case.shape {
                Shape::Positive => {
                    assert!(result.parser_clean);
                    assert_eq!(state, "ready");
                    assert_eq!(regions, case.rows);
                }
                Shape::Zero => {
                    assert!(result.parser_clean);
                    assert_eq!(state, "ready");
                    assert_eq!(regions, 0);
                }
                Shape::Syntax => {
                    assert!(!result.parser_clean);
                    assert_eq!(state, "syntax");
                }
                Shape::RefusedRegion => {
                    assert!(result.parser_clean);
                    assert_eq!(state, "refused");
                }
                Shape::RefusedRoot => panic!("JSX-only refusal fixture registered as TSRX"),
            }
            result
        }),
    }
}

/// Construct the owned source products before giving the caller its API seam.
fn with_calls<T>(
    case: &Case,
    source: &str,
    request: impl FnOnce(&mut dyn FnMut() -> LintResult) -> T,
) -> T {
    let linter = probes::linter(case.registry);
    let filename = case.filename();
    match case.lane {
        Lane::Jsx | Lane::Tsx => {
            let lang = if case.lane == Lane::Jsx {
                JsxLang::Jsx
            } else {
                JsxLang::Tsx
            };
            request(&mut || linter.lint_jsx(black_box(source), filename, lang))
        }
        Lane::Tsrx => request(&mut || linter.lint_tsrx(black_box(source), filename)),
        Lane::PreparedTsrx => with_prepared(source, |prepared| {
            request(&mut || linter.lint_prepared_tsrx(black_box(&prepared), filename))
        }),
    }
}

#[derive(Serialize, Debug, PartialEq, Eq)]
struct Counts {
    total: usize,
    error_count: usize,
    warning_count: usize,
    ir: usize,
    lowered: usize,
    legacy: usize,
    alt_text: usize,
}

fn counts(result: &LintResult) -> Counts {
    let count = |rule| {
        result
            .diagnostics
            .iter()
            .filter(|row| row.rule_name == rule)
            .count()
    };
    Counts {
        total: result.diagnostics.len(),
        error_count: result.error_count,
        warning_count: result.warning_count,
        ir: count(probes::IR),
        lowered: count(probes::LOWERED),
        legacy: count(probes::LEGACY),
        alt_text: count("a11y/alt-text"),
    }
}

fn validate(case: &Case, source: &str, result: &LintResult) -> Counts {
    assert_eq!(result.filename.as_str(), case.filename());
    assert_eq!(
        result.error_count,
        result
            .diagnostics
            .iter()
            .filter(|row| row.severity == Severity::Error)
            .count()
    );
    assert_eq!(
        result.warning_count,
        result
            .diagnostics
            .iter()
            .filter(|row| row.severity == Severity::Warning)
            .count()
    );
    for row in &result.diagnostics {
        assert!(row.start <= row.end && (row.end as usize) <= source.len());
        assert!(
            source.is_char_boundary(row.start as usize)
                && source.is_char_boundary(row.end as usize)
        );
        if [probes::IR, probes::LOWERED, probes::LEGACY].contains(&row.rule_name) {
            assert_eq!(
                source.get(row.start as usize..row.end as usize),
                Some("<img")
            );
            assert_eq!(row.severity, Severity::Warning);
            assert_eq!(row.message.as_str(), "observer image");
        }
    }
    let counts = counts(result);
    let positive = matches!(case.shape, Shape::Positive | Shape::RefusedRoot);
    match case.registry {
        Registry::Mixed => {
            let expected = if positive { case.rows } else { 0 };
            assert_eq!((counts.ir, counts.lowered), (expected, expected));
            let legacy = if matches!(case.lane, Lane::Jsx | Lane::Tsx) {
                expected
            } else {
                0
            };
            assert_eq!(counts.legacy, legacy);
            if case.shape == Shape::Positive {
                assert_eq!(counts.total, expected * 2 + legacy);
                assert_eq!(counts.error_count, 0);
            }
        }
        Registry::Default if case.shape == Shape::Positive => {
            assert_eq!(
                counts.alt_text, case.rows,
                "the actual default image rule must report every region/root"
            );
        }
        Registry::Default => {}
    }
    if case.shape == Shape::Zero {
        assert_eq!(counts.total, 0);
    }
    if matches!(case.shape, Shape::Syntax | Shape::RefusedRegion) {
        assert!(counts.error_count > 0);
        assert!(
            result
                .diagnostics
                .iter()
                .any(|row| row.rule_name.starts_with("parser/"))
        );
    }
    counts
}

fn common(command: &str, case: &Case) -> Value {
    json!({"schema":1,"command":command,"case_id":case.id,"allocator":traffic::ALLOCATOR_NAME,"instrumented":traffic::INSTRUMENTED})
}

fn capture(case: &Case, source: &str, destination: &Path) -> Value {
    assert!(
        destination.is_dir(),
        "capture destination must already exist"
    );
    assert!(
        fs::read_dir(destination)
            .expect("capture directory readable")
            .next()
            .is_none(),
        "capture destination must be empty"
    );
    let admission = route(case, source);
    let (cold, repeat, cold_counts, repeat_counts) = with_calls(case, source, |run| {
        let first = run();
        let first_counts = validate(case, source, &first);
        let cold = format!("{first:?}");
        drop(first);
        let second = run();
        let second_counts = validate(case, source, &second);
        let repeat = format!("{second:?}");
        assert_eq!(cold, repeat, "complete packet changed on repeated input");
        assert_eq!(first_counts, second_counts);
        (cold, repeat, first_counts, second_counts)
    });
    fs::write(destination.join("source.txt"), source).expect("retain exact source");
    fs::write(destination.join("cold.packet"), cold).expect("retain complete first packet");
    fs::write(destination.join("repeat.packet"), repeat).expect("retain complete repeated packet");
    let mut result = common("capture", case);
    result["route"] = serde_json::to_value(admission).expect("route JSON");
    result["cold"] = serde_json::to_value(cold_counts).expect("counts JSON");
    result["repeat"] = serde_json::to_value(repeat_counts).expect("counts JSON");
    result
}

fn ns(started: Instant) -> u64 {
    let ns = u64::try_from(started.elapsed().as_nanos()).expect("bounded observer duration");
    assert!(ns > 0);
    ns
}

fn observe(case: &Case, source: &str) -> Value {
    with_calls(case, source, |run| {
        // No parser, route checker or previous Linter API call precedes this.
        let started = Instant::now();
        let (first, cold_metrics) = traffic::window(|| black_box(run()));
        let cold_ns = ns(started);
        validate(case, source, &first);
        drop(first);
        for _ in 0..case.warmups {
            drop(black_box(run()));
        }
        let started = Instant::now();
        let (_, warm_metrics) = traffic::window(|| {
            for _ in 0..case.iterations {
                drop(black_box(run()));
            }
        });
        let warm_ns = ns(started);
        let mut result = common("observe", case);
        result["cold"] = json!({"elapsed_ns":cold_ns,"calls":cold_metrics.calls,"peak_bytes_over_start":cold_metrics.peak_bytes_over_start});
        result["warm"] = json!({"iterations":case.iterations,"elapsed_ns":warm_ns,"calls":warm_metrics.calls,"peak_bytes_over_start":warm_metrics.peak_bytes_over_start});
        result
    })
}

fn memory(case: &Case, source: &str) -> Value {
    with_calls(case, source, |run| {
        let mut checksum = 0u64;
        for _ in 0..16 {
            let result = black_box(run());
            checksum += u64::try_from(result.diagnostics.len()).expect("bounded diagnostic count");
            drop(result);
        }
        let mut result = common("memory", case);
        result["iterations"] = json!(16);
        result["diagnostic_checksum"] = json!(checksum);
        result
    })
}

fn main() {
    traffic::initialize();
    let arguments: Vec<_> = std::env::args_os().skip(1).collect();
    let command = arguments
        .first()
        .and_then(|value| value.to_str())
        .expect("command required");
    let catalog = cases::catalog();
    if command == "list" {
        assert_eq!(arguments.len(), 1);
        println!("{}", json!({"schema":1,"command":"list","cases":catalog}));
        return;
    }
    let id = arguments
        .get(1)
        .and_then(|value| value.to_str())
        .expect("case required");
    let case = catalog
        .iter()
        .find(|case| case.id == id)
        .expect("unknown case");
    let source = case.source();
    let result = match command {
        "capture" => {
            assert_eq!(arguments.len(), 3);
            capture(
                case,
                &source,
                Path::new(arguments.get(2).expect("capture destination")),
            )
        }
        "observe" => {
            assert_eq!(arguments.len(), 2);
            observe(case, &source)
        }
        "memory" => {
            assert_eq!(arguments.len(), 2);
            memory(case, &source)
        }
        _ => panic!("unknown command"),
    };
    println!("{}", result);
}
