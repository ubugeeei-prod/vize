//! Identical measurement overlay for the old/default API on both sources.
//! The six products windows copy observed_scss/profile.rs, including result
//! destruction INSIDE the window. No local-variable entry is called here.
use davinci_harness::{alloc, instruction};
use serde_json::{Value, json};
use std::{fs::OpenOptions, hint::black_box, io::Write, time::Instant};
use vize_atelier_sfc::scss::ScssProducts;
use vize_l0::{SourceBlock, SourceRoot, Span};
use vize_l1::css::{AuthoredClasses, lang::StyleLanguage};
use vize_l2::lang::scss::ScssProgram;
use vize_l4::{targets::css_rules, write::EmitDocument};

fn inputs() -> [(&'static str, String); 3] {
    [
        ("nested", "$s:3px;.a{padding:$s;.b{margin:$s}}".to_owned()),
        (
            "module",
            include_str!(
                "../../../../tests/_fixtures/_projects/style-preprocessors/src/CssModuleScss.vue"
            )
            .split_once("<style lang=\"scss\" module>")
            .unwrap()
            .1
            .split_once("</style>")
            .unwrap()
            .0
            .to_owned(),
        ),
        (
            "many-rules",
            "$s:4px;".to_owned()
                + &(0..64)
                    .map(|i| format!(".c{i}{{width:$s}}"))
                    .collect::<String>(),
        ),
    ]
}

fn span(value: Span) -> [u32; 2] {
    [value.start, value.end]
}

fn complete(program: &ScssProgram<'_>, classes: &AuthoredClasses) -> Value {
    let mut document = EmitDocument::new(true);
    css_rules::append(&mut document, program);
    let map: Value = serde_json::from_str(
        document
            .source_map("default.scss", program.block().root_source())
            .as_str(),
    )
    .unwrap();
    json!({
        "css": document.as_str(), "map": map,
        "classes": classes.names().iter().map(|s| s.as_str()).collect::<Vec<_>>(),
        "classesComplete": classes.is_complete(),
        "variables": program.variables().iter().map(|v| json!({
            "name": v.name, "span": span(v.span), "value": v.value,
        })).collect::<Vec<_>>(),
        "uses": program.variable_uses().iter().map(|v| json!({
            "span": span(v.span), "declaration": v.declaration,
            "first": program.definition_at(v.span.start).map(|v| span(v.span)),
            "last": program.definition_at(v.span.end - 1).map(|v| span(v.span)),
            "after": program.definition_at(v.span.end).map(|v| span(v.span)),
        })).collect::<Vec<_>>(),
        "runs": program.runs().iter().map(|run| json!({
            "selector": run.selector.as_str(), "selectorSpan": span(run.selector_span),
            "group": run.group,
            "declarations": run.declarations.iter().map(|p| json!({
                "name": p.name, "value": p.value.as_str(),
                "nameSpan": span(p.name_span), "valueSpan": span(p.value_span),
                "valueOrigin": program.value_origin(p.value_span).map(span),
            })).collect::<Vec<_>>(),
        })).collect::<Vec<_>>(),
    })
}

fn packet(block: SourceBlock<'_>) -> Value {
    let separate = StyleLanguage::Scss
        .with_original_structure(block, ScssProgram::lower)
        .unwrap();
    let classes = StyleLanguage::Scss
        .authored_classes(block.source())
        .unwrap();
    let (style, joined) = ScssProducts::read(block).into_parts();
    let joined = complete(&joined.unwrap(), &style.into_authored_classes().unwrap());
    let separate = complete(&separate, &classes);
    assert_eq!(separate, joined);
    json!({"separate": separate, "joined": joined})
}

fn elapsed(mut routine: impl FnMut()) -> u128 {
    let start = Instant::now();
    for _ in 0..32 {
        routine();
    }
    start.elapsed().as_nanos() / 32
}

fn write(output: &mut std::fs::File, value: Value) {
    serde_json::to_writer(&mut *output, &value).unwrap();
    output.write_all(b"\n").unwrap();
    output.sync_data().unwrap();
}

pub fn observe() {
    let mode = std::env::var("VIZE_SCSS_DEFAULT_MODE").unwrap();
    assert!(["packet", "ir", "alloc", "normal"].contains(&mode.as_str()));
    assert_eq!(instruction::requested(), mode == "ir");
    alloc::mark_installed();
    instruction::initialize();
    let mut output = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(std::env::var("VIZE_SCSS_DEFAULT_OUTPUT").unwrap())
        .unwrap();
    write(
        &mut output,
        json!({"event": "start", "mode": mode, "allocator": "CountingAllocator<System>::system", "rows": if mode == "packet" {3} else {9}}),
    );
    for (id, source) in inputs() {
        let block = SourceRoot::new(&source).unwrap().whole_block();
        if mode == "packet" {
            write(
                &mut output,
                json!({"event": "packet", "input": id, "source": source, "packet": packet(block)}),
            );
            continue;
        }
        // This is the original owner's complete run body; formatting/logging
        // and the source's allocation happen outside every measured callback.
        let run = |joined| {
            let (program, classes) = if joined {
                let (style, program) = ScssProducts::read(block).into_parts();
                (program.unwrap(), style.into_authored_classes().unwrap())
            } else {
                let program = StyleLanguage::Scss
                    .with_original_structure(block, ScssProgram::lower)
                    .unwrap();
                (
                    program,
                    StyleLanguage::Scss
                        .authored_classes(block.source())
                        .unwrap(),
                )
            };
            let refs: Vec<_> = program
                .variable_uses()
                .iter()
                .map(|r| program.definition_at(r.span.start).unwrap().span)
                .collect();
            (vize_l4::targets::scss::emit(&program), classes, refs)
        };
        if mode == "normal" {
            let mut old = Vec::new();
            let mut new = Vec::new();
            for i in 0..35 {
                let first = i % 2 == 0;
                let x = elapsed(|| drop(black_box(run(first))));
                let y = elapsed(|| drop(black_box(run(!first))));
                let (a, b) = if first { (y, x) } else { (x, y) };
                old.push(a);
                new.push(b);
            }
            // All 35 raw values, including the four warmup cycles, survive.
            write(
                &mut output,
                json!({"event": "normal", "id": format!("scss-default-separate-{id}"), "ns": old, "warmup": 4, "batch": 32}),
            );
            write(
                &mut output,
                json!({"event": "normal", "id": format!("scss-default-joined-{id}"), "ns": new, "warmup": 4, "batch": 32}),
            );
        } else {
            for (route, joined) in [("separate", false), ("joined", true)] {
                let row = format!("scss-default-{route}-{id}");
                let routine = || drop(black_box(run(joined)));
                if mode == "ir" {
                    instruction::measure(&row, routine);
                    instruction::record(
                        &row,
                        "crates/vize_atelier_sfc/tests/observed_scss/profile.rs",
                        "original parse/lower/classes/emission/definition queries/result drop",
                    );
                    write(&mut output, json!({"event": "ir", "id": row}));
                } else {
                    let metric = alloc::measure(routine).unwrap();
                    write(
                        &mut output,
                        json!({"event": "alloc", "id": row, "calls": metric.calls, "peak": metric.peak_bytes_over_start}),
                    );
                }
            }
        }
        StyleLanguage::Scss.with_original_structure(block, |style| {
            // Original structure setup and teardown stay outside direct lower.
            let row = format!("scss-default-lower-{id}");
            let routine = || drop(black_box(ScssProgram::lower(style).unwrap()));
            match mode.as_str() {
                "ir" => {
                    instruction::measure(&row, routine);
                    instruction::record(&row, "crates/vize_atelier_sfc/tests/observed_scss/profile.rs", "old default lower and result drop; original structure outside");
                    write(&mut output, json!({"event": "ir", "id": row}));
                }
                "alloc" => {
                    let metric = alloc::measure(routine).unwrap();
                    write(&mut output, json!({"event": "alloc", "id": row, "calls": metric.calls, "peak": metric.peak_bytes_over_start}));
                }
                _ => {
                    assert_eq!(mode, "normal");
                    let ns: Vec<_> = (0..35).map(|_| elapsed(routine)).collect();
                    write(&mut output, json!({"event": "normal", "id": row, "ns": ns, "warmup": 4, "batch": 32}));
                }
            }
        });
    }
    write(
        &mut output,
        json!({"event": "complete", "mode": mode, "rows": if mode == "packet" {3} else {9}}),
    );
    output.sync_all().unwrap();
}
