extern crate std;

use super::{StyleLanguage, css};
use crate::container::{ContainerFormat, Vue, lang::style_lang};
use alloc::{string::String, vec::Vec};
use davinci_test_support::corpus::read_corpus_source;
use serde_json::{Value, json};
use std::{fs, hint::black_box, path::Path, time::Instant};
use vize_l0::Allocator;

mod old {
    mod classes;
    pub(super) mod scanner;
}

fn sources() -> Vec<(String, String, String)> {
    let paths: Vec<String> = serde_json::from_str(
        &fs::read_to_string(std::env::var_os("VIZE_CSS_MANIFEST").unwrap()).unwrap(),
    )
    .unwrap();
    let mut inputs: Vec<(String, String, String)> = Vec::new();
    for name in paths {
        let path = Path::new(&name);
        let source = read_corpus_source(path);
        if path.extension().is_some_and(|ext| ext == "css") {
            inputs.push(("standalone-css".into(), name, source.as_str().into()));
        } else {
            let arena = Allocator::default();
            let parsed = Vue.split(&arena, &source);
            for (index, block) in parsed.blocks.iter().enumerate() {
                if block.name != "style" || block.attr("src").is_some() {
                    continue;
                }
                if !matches!(
                    style_lang(block.attr("lang").and_then(|a| a.value)),
                    Ok(StyleLanguage::Css)
                ) {
                    continue;
                }
                let span = block.content;
                inputs.push((
                    "vue-css".into(),
                    std::format!("{name}:{index}"),
                    source[span.start as usize..span.end as usize].into(),
                ));
            }
        }
    }
    inputs
}

fn signature(value: Option<crate::css::AuthoredClasses>) -> Value {
    value.map_or(Value::Null, |c| {
        json!({
            "names": c.names().iter().map(|n| n.as_str()).collect::<Vec<_>>(),
            "complete": c.is_complete(),
        })
    })
}

#[inline(never)]
fn read(reader: &str, source: &str) {
    match reader {
        "old" => {
            black_box(old::scanner::authored_classes(black_box(source)));
        }
        "full" => {
            let sheet = StyleLanguage::Css.structure(black_box(source), 0);
            black_box(css::authored_classes(&sheet));
        }
        "selected" => {
            black_box(StyleLanguage::Css.authored_classes(black_box(source)));
        }
        _ => panic!("unknown reader"),
    }
}

#[test]
#[ignore = "source-pinned paired whole-corpus CSS class measurement"]
fn css_class_profile() {
    let inputs = sources();
    let action = std::env::var("VIZE_CSS_ACTION").unwrap();
    let output = std::env::var_os("VIZE_CSS_OUTPUT").unwrap();
    if action == "parity" {
        let rows: Vec<_> = inputs.iter().map(|(dataset, path, source)| {
            let sheet = StyleLanguage::Css.structure(source, 0);
            let selected = signature(StyleLanguage::Css.authored_classes(source));
            let full = signature(css::authored_classes(&sheet));
            assert_eq!(selected, full, "{path}");
            let old = old::scanner::authored_classes(source).map_or(Value::Null, |c| json!({
                "names": c.names().iter().map(|n| n.as_str()).collect::<Vec<_>>(),
                "complete": c.is_complete(),
            }));
            json!({"dataset":dataset,"path":path,"source":source,"selected":selected,"full":full,"old":old})
        }).collect();
        fs::write(output, serde_json::to_vec(&rows).unwrap()).unwrap();
        return;
    }
    let reader = std::env::var("VIZE_CSS_READER").unwrap();
    let dataset = std::env::var("VIZE_CSS_DATASET").unwrap();
    let selected: Vec<_> = inputs.iter().filter(|(d, _, _)| d == &dataset).collect();
    assert!(!selected.is_empty());
    let passes: usize = std::env::var("VIZE_CSS_PASSES").unwrap().parse().unwrap();
    let started = Instant::now();
    for _ in 0..passes {
        for (_, _, source) in &selected {
            read(black_box(&reader), black_box(source));
        }
    }
    let elapsed = started.elapsed().as_nanos();
    fs::write(
        output,
        serde_json::to_vec(&json!({
            "reader":reader,"dataset":dataset,"files":selected.len(),"passes":passes,
            "sourceBytes":selected.iter().map(|(_, _, s)| s.len()).sum::<usize>(),
            "elapsedNs":elapsed,
        }))
        .unwrap(),
    )
    .unwrap();
}
