//! Actual editor authored-span projection through the shipped public API.
//! The authored fixtures and client windows are frozen across all source builds.

#[cfg(not(all(target_os = "linux", target_arch = "x86_64")))]
compile_error!("this source-only probe targets the existing Linux x86_64 Callgrind lane");

mod instruction;

use std::{hint::black_box, sync::Arc};
use vize_incremental::template::TemplateDocument;
use vize_l0::{Span, pass::NoObserver};

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

const FIXTURE: &str = "fixture:editor-public-authored-span-v1";
const BODY: &str = "<p>雪a😀</p>";

fn source(body: &str) -> Arc<String> {
    Arc::new(format!("<!--🧭-->\r\n<template>{body}</template>"))
}

fn check_edges() -> usize {
    let mut cases = 0;
    for body in ["<p>snowascii</p>", BODY, "", "<i>é\u{10ffff}</i>"] {
        let text = source(body);
        let mut document = TemplateDocument::default();
        let read = document.read(&text, &mut NoObserver).unwrap().unwrap();
        assert_eq!(read.block().source(), body);
        let base = u32::try_from(text.find("<template>").unwrap() + "<template>".len()).unwrap();
        assert_eq!(read.block().span().start, base);
        let mut endpoints = (0..=u32::try_from(body.len() + 1).unwrap()).collect::<Vec<_>>();
        endpoints.push(u32::MAX);
        for &start in &endpoints {
            for &end in &endpoints {
                let expected = body
                    .get(start as usize..end as usize)
                    .map(|_| Span::new(base + start, base + end));
                assert_eq!(read.authored_span(Span::new(start, end)), expected);
                cases += 1;
            }
        }
    }
    cases
}

fn main() {
    let args = std::env::args().skip(1).collect::<Vec<_>>();
    let native = args == ["--native"];
    assert!(native || args.is_empty(), "unexpected arguments");
    if native {
        assert!(
            !instruction::requested(),
            "native preflight is uninstrumented"
        );
    } else {
        assert!(
            instruction::requested(),
            "run through the supplied Callgrind driver"
        );
        instruction::initialize();
    }
    let cases = check_edges();
    let text = source(BODY);
    let mut document = TemplateDocument::default();
    let read = document.read(&text, &mut NoObserver).unwrap().unwrap();
    let base = read.block().span().start;
    let rows = [
        ("editor.projection.empty", Span::new(0, 0)),
        ("editor.projection.ascii", Span::new(0, 3)),
        ("editor.projection.unicode", Span::new(3, 11)),
        ("editor.projection.refused", Span::new(4, 11)),
    ];
    let mut outputs = Vec::new();
    for (id, range) in rows {
        let result = if native {
            read.authored_span(black_box(range))
        } else {
            instruction::measure(id, || read.authored_span(black_box(range)))
        };
        if !native {
            instruction::record(id, FIXTURE, "routine-return");
        }
        let expected = BODY
            .get(range.start as usize..range.end as usize)
            .map(|_| Span::new(base + range.start, base + range.end));
        assert_eq!(result, expected);
        outputs.push(result.map(|span| [span.start, span.end]));
        black_box(result);
    }
    println!(
        "{}",
        serde_json::json!({
            "oracle": "editor-projection-v1", "cases": cases, "outputs": outputs,
            "base": base, "body": BODY,
        })
    );
}
