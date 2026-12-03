//! Identical prospective adapter on609/de46; no production feature changes.
use davinci_harness::{alloc, instruction};
use oxc_ast::ast::{Expression, Statement};
use oxc_span::SourceType;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{env, error::Error, fs, io, time::Instant};
use vize_atelier_sfc::{
    SfcCompileOptions, SfcDescriptor, SfcParseOptions, SfcScriptBlock,
    compile_script::binding_products::{ScriptBindingProducts, script_binding_products},
    compile_sfc, parse_sfc,
};
use vize_carton::{Allocator, SourceRoot, cstr};
use vize_croquis::script_parser::{ScriptParses, SharedProgram};
use vize_croquis::{EffectGraph, EffectGraphScript, build_effect_graph_from_sfc_scripts};
use vize_l1::embed::authored_program::AuthoredProgram;
use vize_l2::query::script::ScriptDeclarations;

#[global_allocator]
static ALLOCATOR: alloc::CountingAllocator = alloc::CountingAllocator::mimalloc();

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
enum Mode {
    Time,
    Observe,
    Instruction,
}
#[derive(Debug, Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
enum Path {
    Bindings,
    PublicEffects,
    CompileRequest,
    CacheCold,
    CacheWarm,
}
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Fixture {
    id: String,
    family: String,
    lang: String,
    direct_calls: usize,
    expected_edges: usize,
    expected_ordinary_bindings: usize,
    expected_setup_bindings: usize,
    ordinary: String,
    setup: String,
    source: String,
}
#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Cell {
    id: String,
    path: Path,
    fixture: Fixture,
    repetitions: u32,
}
#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
enum Metric {
    Time {
        window: &'static str,
        elapsed_ns: u128,
    },
    Observe {
        window: &'static str,
        alloc_calls: u64,
        peak_bytes_over_start: u64,
        live_bytes_over_start: i128,
    },
    Instruction {
        window: &'static str,
        id: String,
    },
}
struct Window<'a> {
    mode: Mode,
    cell: &'a Cell,
    calls: u32,
    elapsed: u128,
    observed: Option<Metric>,
}
impl<'a> Window<'a> {
    fn new(mode: Mode, cell: &'a Cell) -> Self {
        Self {
            mode,
            cell,
            calls: 0,
            elapsed: 0,
            observed: None,
        }
    }
    fn run<T>(&mut self, operation: impl FnOnce() -> T) -> T {
        self.calls += 1;
        match self.mode {
            Mode::Time => {
                let start = Instant::now();
                let value = std::hint::black_box(operation());
                self.elapsed += start.elapsed().as_nanos();
                value
            }
            Mode::Observe => {
                assert_eq!(self.calls, 1, "one allocation window required");
                let before = alloc::stats();
                let (value, metrics) = alloc::measure_returning(operation);
                let after = alloc::stats();
                let metrics = metrics.expect("actual installed counting allocator required");
                self.observed = Some(Metric::Observe {
                    window: "routine-return",
                    alloc_calls: metrics.calls,
                    peak_bytes_over_start: metrics.peak_bytes_over_start,
                    live_bytes_over_start: i128::from(after.live_bytes)
                        - i128::from(before.live_bytes),
                });
                value
            }
            Mode::Instruction => {
                assert_eq!(self.calls, 1, "one actual instruction window required");
                let id = format!("native_script_{}", self.cell.id);
                let value = instruction::measure(&id, operation);
                instruction::record(&id, &self.cell.id, "routine-return");
                value
            }
        }
    }
    fn finish(self) -> Metric {
        let expected = if self.mode == Mode::Time {
            self.cell.repetitions
        } else {
            1
        };
        assert_eq!(self.calls, expected, "every frozen request must execute");
        match self.mode {
            Mode::Time => {
                assert!(self.elapsed > 0);
                Metric::Time {
                    window: "routine-return",
                    elapsed_ns: self.elapsed,
                }
            }
            Mode::Observe => self.observed.expect("actual allocation window absent"),
            Mode::Instruction => Metric::Instruction {
                window: "routine-return",
                id: format!("native_script_{}", self.cell.id),
            },
        }
    }
}
fn repeated(
    mode: Mode,
    cell: &Cell,
    mut request: impl FnMut(&mut Window<'_>, bool) -> Result<Option<Value>, Box<dyn Error>>,
) -> Result<Value, Box<dyn Error>> {
    let repetitions = if mode == Mode::Time {
        cell.repetitions
    } else {
        1
    };
    let mut window = Window::new(mode, cell);
    let mut wire = None;
    for index in 0..repetitions {
        wire = request(&mut window, index + 1 == repetitions)?;
    }
    let wire = wire.ok_or("complete last request wire missing")?;
    Ok(
        json!({ "schema": "vize.native-script-performance.v1", "type": "sample",
        "cell": cell, "mode": mode, "repetitions": repetitions, "wire": wire, "metric": window.finish() }),
    )
}
fn grammar(lang: &str) -> Result<SourceType, Box<dyn Error>> {
    Ok(SourceType::from_path(format!("script.{lang}"))?)
}
fn options(cell: &Cell) -> SfcParseOptions {
    SfcParseOptions {
        filename: cstr!("/native-script-perf/{}.vue", cell.fixture.id),
        source_map: true,
        ..Default::default()
    }
}
fn original<'a>(
    arena: &'a Allocator,
    descriptor: &'a SfcDescriptor<'_>,
    block: &'a SfcScriptBlock<'_>,
) -> Result<AuthoredProgram<'a>, Box<dyn Error>> {
    let root = SourceRoot::new(descriptor.source.as_ref())
        .map_err(|error| format!("source frame: {error:?}"))?;
    let start = u32::try_from(block.loc.start)?;
    let source = descriptor
        .source
        .get(block.loc.start..block.loc.end)
        .ok_or("original block range")?;
    Ok(AuthoredProgram::parse(
        arena,
        root.block(source, start)
            .map_err(|error| format!("original block: {error:?}"))?,
        grammar(block.lang.as_deref().unwrap_or("js"))?,
    ))
}
fn graph(graph: &EffectGraph) -> Result<Value, Box<dyn Error>> {
    let edges: Vec<_> = graph
        .edges()
        .map(|edge| json!({ "from": edge.from, "to": edge.to }))
        .collect();
    Ok(
        json!({ "debug": format!("{graph:?}"), "edges": edges, "summary": graph.summary(), "cycle": graph.find_cycle() }),
    )
}
fn bindings(products: &ScriptBindingProducts) -> Result<Value, Box<dyn Error>> {
    let mut ordinary: Vec<_> = products.ordinary.iter().collect();
    ordinary.sort();
    let mut setup: Vec<_> = products.setup.iter().collect();
    setup.sort();
    Ok(json!({ "ordinary": ordinary, "setup": setup, "effects": graph(&products.effects)? }))
}
fn syntax(syntax: &AuthoredProgram<'_>) -> Result<Value, Box<dyn Error>> {
    let mut names = Vec::new();
    ScriptDeclarations::new(syntax).map_err(|error| format!("declaration refusal: {error:?}"))?.visit(|row| names.push(json!({
        "name": row.name, "span": [row.span.start, row.span.end], "kind": format!("{:?}", row.kind), "export": format!("{:?}", row.export),
        "source": row.span.slice(syntax.block().root_source()),
    })));
    Ok(
        json!({ "source": syntax.block().source(), "span": [syntax.block().start(), syntax.block().end()],
        "requested": format!("{:?}", syntax.source_type()), "program": format!("{:#?}", syntax.parsed().program),
        "diagnostics": format!("{:#?}", syntax.parsed().diagnostics), "panicked": syntax.parsed().panicked, "declarations": names }),
    )
}
fn count_calls(syntax: &AuthoredProgram<'_>) -> Result<usize, Box<dyn Error>> {
    let mut calls = 0;
    ScriptDeclarations::new(syntax)
        .map_err(|error| format!("count refusal: {error:?}"))?
        .visit_with_statements(
            |_| {},
            |statement| match statement {
                Statement::VariableDeclaration(declaration) => {
                    for item in &declaration.declarations {
                        if matches!(item.init, Some(Expression::CallExpression(_))) {
                            calls += 1;
                        }
                    }
                }
                Statement::ExpressionStatement(statement)
                    if matches!(statement.expression, Expression::CallExpression(_)) =>
                {
                    calls += 1
                }
                _ => {}
            },
        );
    Ok(calls)
}
fn observe(cell: &Cell, mode: Mode) -> Result<Value, Box<dyn Error>> {
    match cell.path {
        Path::Bindings => {
            let descriptor = parse_sfc(&cell.fixture.source, options(cell))
                .map_err(|error| format!("parse: {error:?}"))?;
            let arena = Allocator::new();
            let ordinary = descriptor
                .script
                .as_ref()
                .map(|block| original(&arena, &descriptor, block))
                .transpose()?;
            let setup = descriptor
                .script_setup
                .as_ref()
                .map(|block| original(&arena, &descriptor, block))
                .transpose()?;
            let calls = ordinary.as_ref().map(count_calls).transpose()?.unwrap_or(0)
                + setup.as_ref().map(count_calls).transpose()?.unwrap_or(0);
            assert_eq!(
                calls, cell.fixture.direct_calls,
                "actual original direct-call count differs"
            );
            repeated(mode, cell, |window, last| {
                let products = window
                    .run(|| script_binding_products(&descriptor, ordinary.as_ref(), setup.as_ref()))
                    .map_err(|error| format!("binding refusal: {error:?}"))?;
                assert_eq!(
                    products.effects.edges().count(),
                    cell.fixture.expected_edges,
                    "actual declared reactive edge count"
                );
                assert_eq!(
                    products.ordinary.len(),
                    cell.fixture.expected_ordinary_bindings,
                    "actual ordinary shadow bindings"
                );
                assert_eq!(
                    products.setup.len(),
                    cell.fixture.expected_setup_bindings,
                    "actual setup shadow bindings"
                );
                if !last {
                    return Ok(None);
                }
                Ok(Some(
                    json!({ "products": bindings(&products)?, "actual_direct_calls": calls,
                    "ordinary": ordinary.as_ref().map(syntax).transpose()?, "setup": setup.as_ref().map(syntax).transpose()? }),
                ))
            })
        }
        Path::PublicEffects => repeated(mode, cell, |window, last| {
            let product = window.run(|| {
                build_effect_graph_from_sfc_scripts(
                    (!cell.fixture.ordinary.is_empty()).then(|| {
                        EffectGraphScript::new(
                            &cell.fixture.ordinary,
                            Some(cell.fixture.lang.as_str()),
                        )
                    }),
                    (!cell.fixture.setup.is_empty()).then(|| {
                        EffectGraphScript::new(
                            &cell.fixture.setup,
                            Some(cell.fixture.lang.as_str()),
                        )
                    }),
                )
            });
            assert_eq!(
                product.edges().count(),
                cell.fixture.expected_edges,
                "actual existing public edge count"
            );
            if last {
                Ok(Some(graph(&product)?))
            } else {
                Ok(None)
            }
        }),
        Path::CompileRequest => repeated(mode, cell, |window, last| {
            let product = window
                .run(|| {
                    let parse = options(cell);
                    let descriptor = parse_sfc(&cell.fixture.source, parse.clone())
                        .map_err(|error| format!("whole request parse: {error:?}"))?;
                    compile_sfc(
                        &descriptor,
                        SfcCompileOptions {
                            parse,
                            ..Default::default()
                        },
                    )
                    .map_err(|error| format!("whole request compile: {error:?}"))
                })
                .map_err(|error: String| -> Box<dyn Error> { error.into() })?;
            if !product.errors.is_empty() {
                return Err(format!("whole request retained errors: {:?}", product.errors).into());
            }
            if last {
                Ok(Some(serde_json::to_value(product)?))
            } else {
                Ok(None)
            }
        }),
        Path::CacheCold => repeated(mode, cell, |window, last| {
            // A new empty arena and handle per request; no arena growth or
            // parse-cache reuse is hidden in this cold family.
            let arena = oxc_allocator::Allocator::default();
            let parses = ScriptParses::new(&arena);
            cache_request(window, cell, &parses, None, last)
        }),
        Path::CacheWarm => {
            // Explicit warm family only. The original prime is retained, and
            // every actual hit is checked against its real Program address.
            let arena = oxc_allocator::Allocator::default();
            let parses = ScriptParses::new(&arena);
            let profile = grammar(&cell.fixture.lang)?;
            let ordinary = (!cell.fixture.ordinary.is_empty())
                .then(|| parses.program(&cell.fixture.ordinary, profile));
            let setup = (!cell.fixture.setup.is_empty())
                .then(|| parses.program(&cell.fixture.setup, profile));
            let addresses = (
                ordinary
                    .as_ref()
                    .map(|kept| core::ptr::from_ref(&kept.get().program) as usize),
                setup
                    .as_ref()
                    .map(|kept| core::ptr::from_ref(&kept.get().program) as usize),
            );
            repeated(mode, cell, |window, last| {
                cache_request(window, cell, &parses, Some(addresses), last)
            })
        }
    }
}
fn cache_request(
    window: &mut Window<'_>,
    cell: &Cell,
    parses: &ScriptParses<'_>,
    primed: Option<(Option<usize>, Option<usize>)>,
    last: bool,
) -> Result<Option<Value>, Box<dyn Error>> {
    let profile = grammar(&cell.fixture.lang)?;
    let read = |text: &str| {
        if text.is_empty() {
            return None;
        }
        let first = parses.program(text, profile);
        let second = parses.program(text, profile);
        let same = core::ptr::eq(&first.get().program, &second.get().program);
        Some((first, same))
    };
    let (ordinary, setup) =
        window.run(|| (read(&cell.fixture.ordinary), read(&cell.fixture.setup)));
    let wire = |product: Option<(SharedProgram<'_>, bool)>,
                expected: Option<usize>|
     -> Result<Value, Box<dyn Error>> {
        let Some((kept, same)) = product else {
            return Ok(Value::Null);
        };
        assert!(same, "two actual reads must share their original Program");
        let address = core::ptr::from_ref(&kept.get().program) as usize;
        if let Some(expected) = expected {
            assert_eq!(
                address, expected,
                "warm hit replaced its actual original Program"
            );
        }
        assert!(
            !kept.get().panicked && kept.get().diagnostics.is_empty(),
            "cache cannot mask failed syntax"
        );
        Ok(
            json!({ "source": kept.get().program.source_text, "program": format!("{:#?}", kept.get().program),
            "diagnostics": format!("{:#?}", kept.get().diagnostics), "same_original": same,
            "primed_original": expected.map(|expected| expected == address) }),
        )
    };
    if !last {
        // Validate each actual read even when only the final complete wire is emitted.
        for (product, expected) in [
            (&ordinary, primed.and_then(|pair| pair.0)),
            (&setup, primed.and_then(|pair| pair.1)),
        ] {
            if let Some((kept, same)) = product {
                assert!(*same);
                assert!(!kept.get().panicked && kept.get().diagnostics.is_empty());
                if let Some(expected) = expected {
                    assert_eq!(core::ptr::from_ref(&kept.get().program) as usize, expected);
                }
            }
        }
        return Ok(None);
    }
    Ok(Some(json!({ "requested_profile": format!("{profile:?}"),
        "ordinary": wire(ordinary, primed.and_then(|pair| pair.0))?, "setup": wire(setup, primed.and_then(|pair| pair.1))? })))
}
fn main() -> Result<(), Box<dyn Error>> {
    let arguments: Vec<_> = env::args().collect();
    if arguments.len() != 3 {
        return Err("expected mode and exact frozen cells JSON".into());
    }
    let mode = match arguments[1].as_str() {
        "time" => Mode::Time,
        "observe" => Mode::Observe,
        "instruction" => Mode::Instruction,
        _ => return Err("unknown mode".into()),
    };
    alloc::mark_installed();
    if mode == Mode::Instruction {
        instruction::initialize();
    } else {
        assert!(
            !instruction::requested(),
            "normal mode cannot request instrumented windows"
        );
    }
    let cells: Vec<Cell> = serde_json::from_slice(&fs::read(&arguments[2])?)?;
    assert_eq!(cells.len(), 125);
    let status = fs::read_to_string("/proc/self/status")?;
    let affinity = status
        .lines()
        .find(|line| line.starts_with("Cpus_allowed_list:"))
        .ok_or("actual CPU affinity absent")?;
    println!(
        "{}",
        json!({ "schema": "vize.native-script-performance.v1", "type": "process", "mode": mode,
        "allocator": "CountingAllocator<mimalloc::MiMalloc>", "cells": cells.len(), "actual_affinity": affinity })
    );
    let stdout = io::stdout();
    let mut output = stdout.lock();
    for cell in &cells {
        serde_json::to_writer(&mut output, &observe(cell, mode)?)?;
        use io::Write;
        output.write_all(b"\n")?;
    }
    Ok(())
}
