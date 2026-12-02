//! The identical observation overlay compiled on both frozen source histories.
use oxc_parser::ParserReturn;
use oxc_span::SourceType;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{env, error::Error, fs, io, path::Path};
use vize_atelier_sfc::{
    SfcCompileOptions, SfcDescriptor, SfcParseOptions, SfcScriptBlock,
    compile_script::binding_products::script_binding_products, compile_sfc, parse_sfc,
};
use vize_carton::{Allocator, CompactString, SourceRoot, cstr};
use vize_croquis::script_parser::{ScriptParses, with_shared_parse};
use vize_l1::embed::authored_program::AuthoredProgram;
use vize_l2::query::script::ScriptDeclarations;
#[derive(Debug)]
struct FrameFailure(vize_l0::SourceFrameError);
impl core::fmt::Display for FrameFailure {
    fn fmt(&self, output: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        write!(output, "source frame: {:?}", self.0)
    }
}
impl Error for FrameFailure {}

#[derive(Deserialize)]
struct Fixture {
    name: CompactString,
    source: CompactString,
    expected: CompactString,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Declaration {
    name: CompactString,
    source: CompactString,
    start: u32,
    end: u32,
    kind: CompactString,
    export: CompactString,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Program {
    role: &'static str,
    source: CompactString,
    start: u32,
    end: u32,
    requested_profile: CompactString,
    program_profile: CompactString,
    panicked: bool,
    diagnostics_count: usize,
    statements: usize,
    full_program: CompactString,
    full_diagnostics: CompactString,
    declaration_status: CompactString,
    declarations: Vec<Declaration>,
}
#[derive(Serialize)]
struct Edge {
    from: CompactString,
    to: CompactString,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Products {
    status: CompactString,
    refusal: Option<CompactString>,
    ordinary: Vec<CompactString>,
    setup: Vec<CompactString>,
    edges: Vec<Edge>,
    summary: Option<Value>,
    cycle: Option<Vec<CompactString>>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Observation {
    name: CompactString,
    expected: CompactString,
    source: CompactString,
    container_status: &'static str,
    container_diagnostics: Option<CompactString>,
    programs: Vec<Program>,
    products: Products,
    compile: Value,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CacheObservation {
    name: &'static str,
    passed: bool,
    full_programs: Vec<CompactString>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Report {
    schema: &'static str,
    observations: Vec<Observation>,
    cache: Vec<CacheObservation>,
}

fn grammar(lang: Option<&str>) -> SourceType {
    let path = match lang.map(str::trim) {
        Some(l) if l.eq_ignore_ascii_case("ts") => "script.ts",
        Some(l) if l.eq_ignore_ascii_case("tsx") => "script.tsx",
        Some(l) if l.eq_ignore_ascii_case("jsx") => "script.jsx",
        _ => "script.js",
    };
    SourceType::from_path(path).unwrap_or_default()
}
fn original<'a>(
    arena: &'a Allocator,
    descriptor: &'a SfcDescriptor<'_>,
    block: &'a SfcScriptBlock<'_>,
) -> Result<AuthoredProgram<'a>, Box<dyn Error>> {
    let root = SourceRoot::new(descriptor.source.as_ref()).map_err(FrameFailure)?;
    let start = u32::try_from(block.loc.start)?;
    let source = descriptor
        .source
        .get(block.loc.start..block.loc.end)
        .ok_or("block range")?;
    Ok(AuthoredProgram::parse(
        arena,
        root.block(source, start).map_err(FrameFailure)?,
        grammar(block.lang.as_deref()),
    ))
}
fn program(syntax: &AuthoredProgram<'_>, role: &'static str) -> Program {
    let block = syntax.block();
    let parsed = syntax.parsed();
    let mut declarations = Vec::new();
    let declaration_status = match ScriptDeclarations::new(syntax) {
        Ok(query) => {
            query.visit(|row| {
                declarations.push(Declaration {
                    name: CompactString::new(row.name),
                    source: CompactString::new(row.span.slice(block.root_source())),
                    start: row.span.start,
                    end: row.span.end,
                    kind: cstr!("{:?}", row.kind),
                    export: cstr!("{:?}", row.export),
                })
            });
            CompactString::new("complete")
        }
        Err(error) => cstr!("{error:?}"),
    };
    Program {
        role,
        source: CompactString::new(block.source()),
        start: block.start(),
        end: block.end(),
        requested_profile: cstr!("{:?}", syntax.source_type()),
        program_profile: cstr!("{:?}", parsed.program.source_type),
        panicked: parsed.panicked,
        diagnostics_count: parsed.diagnostics.len(),
        statements: parsed.program.body.len(),
        full_program: cstr!("{:#?}", parsed.program),
        full_diagnostics: cstr!("{:#?}", parsed.diagnostics),
        declaration_status,
        declarations,
    }
}
fn refused(status: &str, refusal: CompactString) -> Products {
    Products {
        status: CompactString::new(status),
        refusal: Some(refusal),
        ordinary: Vec::new(),
        setup: Vec::new(),
        edges: Vec::new(),
        summary: None,
        cycle: None,
    }
}
fn observe(fixture: Fixture) -> Result<Observation, Box<dyn Error>> {
    let parse_options = SfcParseOptions {
        filename: cstr!("/native-script-facts/{}.vue", fixture.name),
        source_map: true,
        ..Default::default()
    };
    let descriptor = match parse_sfc(&fixture.source, parse_options.clone()) {
        Ok(descriptor) => descriptor,
        Err(error) => {
            return Ok(Observation {
                name: fixture.name,
                expected: fixture.expected,
                source: fixture.source.clone(),
                container_status: "refused",
                container_diagnostics: Some(cstr!("{error:#?}")),
                programs: Vec::new(),
                products: refused("container", CompactString::new("container unavailable")),
                compile: Value::Null,
            });
        }
    };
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
    let programs = ordinary
        .iter()
        .map(|syntax| program(syntax, "ordinary"))
        .chain(setup.iter().map(|syntax| program(syntax, "setup")))
        .collect();
    let products = match script_binding_products(&descriptor, ordinary.as_ref(), setup.as_ref()) {
        Ok(products) => {
            let mut ordinary: Vec<_> = products.ordinary.into_iter().collect();
            ordinary.sort();
            let mut setup: Vec<_> = products.setup.into_iter().collect();
            setup.sort();
            Products {
                status: CompactString::new("complete"),
                refusal: None,
                ordinary,
                setup,
                edges: products
                    .effects
                    .edges()
                    .map(|edge| Edge {
                        from: edge.from.clone(),
                        to: edge.to.clone(),
                    })
                    .collect(),
                summary: Some(serde_json::to_value(products.effects.summary())?),
                cycle: products.effects.find_cycle(),
            }
        }
        Err(error) => refused("refused", cstr!("{error:?}")),
    };
    let compile = serde_json::to_value(compile_sfc(
        &descriptor,
        SfcCompileOptions {
            parse: parse_options,
            ..Default::default()
        },
    ))?;
    Ok(Observation {
        name: fixture.name,
        expected: fixture.expected,
        source: fixture.source.clone(),
        container_status: "complete",
        container_diagnostics: None,
        programs,
        products,
        compile,
    })
}
fn snapshot(parsed: &ParserReturn<'_>) -> CompactString {
    cstr!(
        "{:#?}\n{:#?}\n{}",
        parsed.program,
        parsed.diagnostics,
        parsed.panicked
    )
}
fn address(parsed: &ParserReturn<'_>) -> usize {
    core::ptr::from_ref(&parsed.program) as usize
}
fn cache() -> Vec<CacheObservation> {
    let arena = oxc_allocator::Allocator::default();
    let parses = ScriptParses::new(&arena);
    let text = "const value = 1;\n";
    let first = parses.program(text, SourceType::ts());
    let copy = CompactString::new(text);
    let same = parses.program(&copy, SourceType::ts());
    let other = parses.program("const value = 2;\n", SourceType::ts());
    let mut result = vec![CacheObservation {
        name: "equal-text-and-dialect",
        passed: address(first.get()) == address(same.get())
            && address(first.get()) != address(other.get()),
        full_programs: vec![
            snapshot(first.get()),
            snapshot(same.get()),
            snapshot(other.get()),
        ],
    }];
    let malformed = "import {ref} from 'vue';const broken=(";
    let shared = with_shared_parse(Some(&parses), malformed, SourceType::ts(), snapshot);
    let private = with_shared_parse(None, malformed, SourceType::ts(), snapshot);
    result.push(CacheObservation {
        name: "complete-recovered-program-and-diagnostics",
        passed: shared == private,
        full_programs: vec![shared, private],
    });
    let separate = ScriptParses::new(&arena).program(text, SourceType::ts());
    result.push(CacheObservation {
        name: "independent-handle",
        passed: address(first.get()) != address(separate.get()),
        full_programs: vec![snapshot(separate.get())],
    });
    let ts = parses.program(text, SourceType::from_path("script.ts").unwrap_or_default());
    let tsx = parses.program(
        text,
        SourceType::from_path("script.tsx").unwrap_or_default(),
    );
    result.push(CacheObservation {
        name: "requested-profile-custody",
        passed: address(first.get()) == address(ts.get())
            && address(first.get()) != address(tsx.get()),
        full_programs: vec![snapshot(ts.get()), snapshot(tsx.get())],
    });
    let mut full_programs = Vec::new();
    let mut passed = true;
    for (text, reuse) in [
        ("import x from 'x'; const count=0;", true),
        ("const count=await load(); import x from 'x';", false),
        ("import x from 'x'; const broken=(", false),
    ] {
        for dialect in [SourceType::ts(), SourceType::tsx()] {
            let unambiguous = parses.program(text, dialect);
            let module = parses.program(text, dialect.with_module(true));
            passed &= (address(unambiguous.get()) == address(module.get())) == reuse;
            full_programs.extend([snapshot(unambiguous.get()), snapshot(module.get())]);
        }
    }
    result.push(CacheObservation {
        name: "module-goal-alias-policy",
        passed,
        full_programs,
    });
    for n in 0..40 {
        let _ = parses.program(&cstr!("const growth{n}={n};"), SourceType::ts());
    }
    result.push(CacheObservation {
        name: "retained-parse-during-list-growth",
        passed: first.get().program.source_text == text
            && address(first.get()) == address(parses.program(text, SourceType::ts()).get()),
        full_programs: vec![snapshot(first.get())],
    });
    let kept = {
        let owner = ScriptParses::new(&arena);
        owner.program("export const answer=42;", SourceType::ts())
    };
    result.push(CacheObservation {
        name: "kept-parse-after-handle-drop",
        passed: kept.get().program.source_text == "export const answer=42;"
            && kept.get().program.body.len() == 1
            && !kept.get().panicked,
        full_programs: vec![snapshot(kept.get())],
    });
    let inner = "const inner=2;";
    let nested = with_shared_parse(Some(&parses), text, SourceType::ts(), |outer| {
        with_shared_parse(Some(&parses), inner, SourceType::ts(), |nested| {
            (address(outer), address(nested), snapshot(nested))
        })
    });
    result.push(CacheObservation {
        name: "reentrant-callback-custody",
        passed: nested.0 == address(first.get())
            && nested.1 == address(parses.program(inner, SourceType::ts()).get()),
        full_programs: vec![nested.2],
    });
    result
}
fn main() -> Result<(), Box<dyn Error>> {
    let input = env::args_os()
        .nth(1)
        .ok_or("fixture manifest argument required")?;
    if !Path::new(&input).is_file() {
        return Err("fixture manifest must be a file".into());
    }
    let bytes = fs::read(input)?;
    let fixtures: Vec<Fixture> = serde_json::from_slice(&bytes)?;
    let observations = fixtures
        .into_iter()
        .map(observe)
        .collect::<Result<Vec<_>, _>>()?;
    let report = Report {
        schema: "vize.native-script-facts-observation.v1",
        observations,
        cache: cache(),
    };
    serde_json::to_writer(io::stdout().lock(), &report)?;
    Ok(())
}
