//! Public whole-request A/B driver; copy this file unchanged to both revisions.
//! Usage: static_owner_dom_profile <observe|time|instruction> <repetitions> <samples>
//! Observe/instruction require repetitions=1. Time includes output destruction;
//! observe/instruction end at request return. Every process performs one untimed
//! preflight per case; time samples also validate one separate untimed request.
//! Instruction mode requires Linux x86_64, VIZE_INSTRUCTION_COUNTS=1, Valgrind,
//! and the existing davinci_harness/instruction-counts dependency feature.

#![expect(
    clippy::expect_used,
    clippy::panic,
    reason = "benchmark tooling refuses invalid inputs, failed requests and missing instrumentation"
)]

use davinci_harness::{
    alloc::{CountingAllocator, mark_installed, measure_returning},
    instruction,
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{alloc::System, fmt::Write, hint::black_box, time::Instant};
use vize_l0::{Allocator, String};
use vize_l1_to_l2::LegacyCaps;
use vize_l4::targets::dom::artifact::{
    DomEmit, DomEmitMode, DomEmitOptions, emit_dom_source_with_options,
};

#[global_allocator]
static ALLOCATOR: CountingAllocator<System> = CountingAllocator::system();
const SCHEMA: &str = "vize.static-owner-dom-profile.v1";
const MAX_REQUESTS_PER_CASE: u32 = 100_000;
const MAX_SAMPLES: u32 = 100;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Mode {
    Observe,
    Time,
    Instruction,
}

impl Mode {
    fn name(self) -> &'static str {
        match self {
            Self::Observe => "observe",
            Self::Time => "time",
            Self::Instruction => "instruction",
        }
    }
}

struct Config {
    mode: Mode,
    repetitions: u32,
    samples: u32,
}

fn positive(text: &str, maximum: u32) -> Result<u32, &'static str> {
    if text.is_empty() || text.starts_with('0') || !text.bytes().all(|b| b.is_ascii_digit()) {
        return Err("counts must be positive canonical decimal integers");
    }
    let value: u32 = text.parse().map_err(|_| "count overflow")?;
    if value > maximum {
        return Err("count exceeds the bounded benchmark limit");
    }
    Ok(value)
}

impl Config {
    fn parse() -> Result<Self, &'static str> {
        let mut arguments = std::env::args().skip(1);
        let mode = match arguments.next().as_deref() {
            Some("observe") => Mode::Observe,
            Some("time") => Mode::Time,
            Some("instruction") => Mode::Instruction,
            _ => return Err("mode must be observe, time or instruction"),
        };
        let repetitions = positive(
            &arguments.next().ok_or("missing repetitions")?,
            MAX_REQUESTS_PER_CASE,
        )?;
        let samples = positive(&arguments.next().ok_or("missing samples")?, MAX_SAMPLES)?;
        if arguments.next().is_some() {
            return Err("unexpected extra argument");
        }
        if mode != Mode::Time && repetitions != 1 {
            return Err("observe/instruction require exactly one request per sample");
        }
        if repetitions * samples > MAX_REQUESTS_PER_CASE {
            return Err("repetitions times samples exceeds 100000 requests per case");
        }
        let instrumented = instruction::requested();
        if (mode == Mode::Instruction) != instrumented {
            return Err("VIZE_INSTRUCTION_COUNTS=1 must be selected only for instruction mode");
        }
        if mode == Mode::Instruction {
            if !cfg!(all(target_os = "linux", target_arch = "x86_64")) {
                return Err("instruction mode requires Linux x86_64");
            }
            instruction::initialize();
        }
        Ok(Self {
            mode,
            repetitions,
            samples,
        })
    }
}

struct Fixture {
    name: &'static str,
    source: String,
}

fn fixtures() -> [Fixture; 6] {
    let mut wide = String::from("<section class='wide'>");
    for _ in 0..64 {
        wide.push_str("<article class='row'><span>fixed</span><b :title='1'>text</b></article>");
    }
    wide.push_str("</section>");
    [
        Fixture {
            name: "small",
            source: String::from("<div id='small'>value</div>"),
        },
        Fixture {
            name: "static-wide64",
            source: wide,
        },
        Fixture {
            name: "control",
            source: String::from(
                "<section><p v-if='ready && open' class='a'>one</p><p v-else>two</p><i v-for='(row, index) in rows' :key='row.id'>{{ row.label }} {{ index }}</i></section>",
            ),
        },
        Fixture {
            name: "slots",
            source: String::from(
                "<Card :active='active'><template #default='{ row }'><span v-if='row.ok'>{{ row.name }}</span><i v-else>empty</i></template><template #footer><b>fixed</b></template></Card>",
            ),
        },
        Fixture {
            name: "foreign",
            source: String::from(
                "<svg><g id='axis'><rect :width='100'/></g><foreignObject><div class='html'><span>inside</span></div></foreignObject></svg><math><mrow><mi>x</mi><mo>+</mo><mn>1</mn></mrow></math>",
            ),
        },
        Fixture {
            name: "dynamic-text",
            source: String::from(
                "<div class='message'>before {{ message }} after<span :title='title'>{{ detail }} tail</span><p>{{ count + 1 }}</p></div>",
            ),
        },
    ]
}

fn request(fixture: &Fixture, options: &DomEmitOptions<'_>) -> DomEmit {
    let arena = Allocator::new();
    emit_dom_source_with_options(
        &arena,
        black_box(fixture.source.as_str()),
        LegacyCaps::VUE3,
        black_box(options),
    )
    .unwrap_or_else(|error| {
        panic!(
            "{} hoist_static={}: {error:?}",
            fixture.name, options.hoist_static
        )
    })
}

fn sha256(bytes: &[u8]) -> String {
    let mut result = String::with_capacity(64);
    for byte in Sha256::digest(bytes) {
        write!(&mut result, "{byte:02x}").expect("writing a digest to an owned string");
    }
    result
}

fn fingerprint(output: &DomEmit) -> Value {
    let sections = output.sections;
    assert!(sections.imports_len <= output.preamble.len());
    assert!(
        sections.assets_start <= sections.assets_end && sections.assets_end <= output.code.len()
    );
    assert!(
        sections.return_expr_start <= sections.return_expr_end
            && sections.return_expr_end <= output.code.len()
    );
    let parts = json!({
        "preamble": {"bytes": output.preamble.len(), "sha256": sha256(output.preamble.as_bytes()).as_str()},
        "code": {"bytes": output.code.len(), "sha256": sha256(output.code.as_bytes()).as_str()},
        "sections": [sections.imports_len, sections.assets_start, sections.assets_end,
            sections.return_expr_start, sections.return_expr_end],
        "helpers": output.helpers.imports().map(|(export, alias)| json!([export, alias])).collect::<Vec<_>>(),
    });
    let bytes = serde_json::to_vec(&parts).expect("fingerprint metadata serializes");
    json!({"sha256": sha256(&bytes).as_str(), "parts": parts})
}

fn instruction_id(fixture: &Fixture, enabled: bool, sample: u32) -> String {
    let mut id = String::from("static_owner_dom_");
    for character in fixture.name.chars() {
        id.push(if character == '-' { '_' } else { character });
    }
    write!(
        &mut id,
        "_{}_s{sample}",
        if enabled { "static" } else { "no_static" }
    )
    .expect("writing an instruction id to an owned string");
    id
}

fn sample(
    config: &Config,
    fixture: &Fixture,
    options: &DomEmitOptions<'_>,
    ordinal: u32,
) -> (Value, Value) {
    match config.mode {
        Mode::Observe => {
            let (output, allocation) = measure_returning(|| black_box(request(fixture, options)));
            let allocation = allocation.expect("counting allocator must be installed");
            let output_fingerprint = fingerprint(&output);
            drop(output);
            (
                output_fingerprint,
                json!({
                    "window": "whole-request-return", "result_drop": "outside",
                    "alloc_calls": allocation.calls, "peak_bytes_over_start": allocation.peak_bytes_over_start,
                }),
            )
        }
        Mode::Time => {
            let start = Instant::now();
            for _ in 0..config.repetitions {
                drop(black_box(request(fixture, options)));
            }
            let elapsed = u64::try_from(start.elapsed().as_nanos()).expect("bounded wall duration");
            // Validate a separate complete output after stopping the timer.
            let output = request(fixture, options);
            let output_fingerprint = fingerprint(&output);
            drop(output);
            (
                output_fingerprint,
                json!({
                    "window": "whole-request-and-result-drop", "result_drop": "inside",
                    "elapsed_ns": elapsed,
                    "validation": "separate-untimed-request-after-sample",
                }),
            )
        }
        Mode::Instruction => {
            let id = instruction_id(fixture, options.hoist_static, ordinal);
            let output = instruction::measure(id.as_str(), || request(fixture, options));
            instruction::record(id.as_str(), fixture.name, "whole-request-return");
            let output_fingerprint = fingerprint(&output);
            drop(output);
            (
                output_fingerprint,
                json!({
                    "window": "whole-request-return", "result_drop": "outside",
                    "bench_id": id.as_str(), "counter_source": "callgrind-dump",
                }),
            )
        }
    }
}

fn main() -> Result<(), &'static str> {
    let config = Config::parse()?;
    mark_installed();
    for fixture in fixtures() {
        let source_hash = sha256(fixture.source.as_bytes());
        for hoist_static in [true, false] {
            let options = DomEmitOptions {
                mode: DomEmitMode::Module,
                prefix_identifiers: true,
                hoist_static,
                ..DomEmitOptions::DEFAULT
            };
            let preflight = request(&fixture, &options);
            let expected = fingerprint(&preflight);
            drop(preflight);
            println!(
                "{}",
                json!({
                    "schema": SCHEMA, "kind": "case", "mode": config.mode.name(),
                    "fixture": fixture.name, "source_sha256": source_hash.as_str(),
                    "source_bytes": fixture.source.len(), "hoist_static": hoist_static,
                    "options": {"mode": "module", "prefix_identifiers": true, "caps": "Vue3"},
                    "allocator": "CountingAllocator<System>", "output": &expected,
                    "setup": "fixture-and-hashes-outside-window;one-untimed-preflight-per-case",
                })
            );
            for ordinal in 0..config.samples {
                let (observed, measurement) = sample(&config, &fixture, &options, ordinal);
                assert_eq!(
                    observed, expected,
                    "{} static={hoist_static} sample={ordinal}",
                    fixture.name
                );
                println!(
                    "{}",
                    json!({
                        "schema": SCHEMA, "kind": "sample", "mode": config.mode.name(),
                        "fixture": fixture.name, "source_sha256": source_hash.as_str(),
                        "hoist_static": hoist_static, "sample": ordinal,
                        "repetitions": config.repetitions, "output": observed,
                        "measurement": measurement,
                    })
                );
            }
        }
    }
    Ok(())
}
