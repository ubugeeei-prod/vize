//! Complete native OptionsObserver facts. No allocation or timing measurement.
use serde_json::{Value, json};
use std::{env, error::Error, fs};
use vize_l0::{Allocator, Lang, SourceRoot, Span};
use vize_l1::embed::{
    EmbedSource,
    syntax::{ProgramOptions, parse_program_once},
};
use vize_l2::framework::vue::{OptionsAnalysis, OptionsObserver};
use vize_l2::lang::js::{L2IrProducer, ProgramInput, ProgramScope};

// The original allocation-control observe path, with formatting only changed.
fn observe(source: &str) -> Option<OptionsAnalysis> {
    let arena = Allocator::default();
    let root = SourceRoot::new(source).ok()?;
    let span = Span::new(0, source.len().try_into().ok()?);
    let syntax = parse_program_once(
        &arena,
        EmbedSource::authored(source, span).ok()?,
        ProgramOptions::module(Lang::Js),
    );
    let input = ProgramInput::checked(syntax.admitted_program()?, root.whole_block(), 0).ok()?;
    let mut observer = OptionsObserver::new();
    L2IrProducer::new(&arena, source)
        .ok()?
        .program_observed(input, ProgramScope::Nested, &mut observer)
        .ok()?;
    observer.finish().ok()
}

fn write_rows(path: &str, rows: &[Value]) -> Result<(), Box<dyn Error>> {
    fs::write(
        path,
        serde_json::to_vec_pretty(&json!({
            "schema": "vize.options-native-facts.functional-capture",
            "version": 1,
            "scope": "complete native OptionsObserver facts only; no allocation, timing or counters; not performance qualification",
            "rows": rows,
        }))?,
    )?;
    Ok(())
}

fn main() -> Result<(), Box<dyn Error>> {
    let arguments = env::args().skip(1).collect::<Vec<_>>();
    let [cases_path, output_path, expected_path] = arguments.as_slice() else {
        return Err(
            "usage: native_facts <native-cases.json> <output.json> <native-facts.expected.json>"
                .into(),
        );
    };
    let input: Value = serde_json::from_slice(&fs::read(cases_path)?)?;
    let expected: Value = serde_json::from_slice(&fs::read(expected_path)?)?;
    let cases = input.as_array().ok_or("native cases array")?;
    let baseline = expected["rows"].as_array().ok_or("native baseline rows")?;
    assert_eq!(
        cases.len(),
        41,
        "the original 41 native inputs are required"
    );
    assert_eq!(
        baseline.len(),
        41,
        "the original 41 baseline rows are required"
    );
    for (case, original) in cases.iter().zip(baseline) {
        assert_eq!(case["id"], original["id"], "native input/baseline order");
        assert!(case["id"].as_str().is_some(), "native case id");
        assert!(case["script"].as_str().is_some(), "native source");
        assert!(
            original["factsDebug"]
                .as_str()
                .is_some_and(|facts| facts.starts_with("Some(")),
            "the frozen native baseline must retain actual facts for every row"
        );
    }
    let mut rows = Vec::new();
    write_rows(output_path, &rows)?;
    for case in cases {
        let facts = observe(case["script"].as_str().unwrap());
        rows.push(json!({"id": case["id"], "factsDebug": format!("{facts:?}")}));
        write_rows(output_path, &rows)?;
    }
    // Retain every actual row before asserting. Historical allocation fields in
    // the unchanged baseline are evidence only, and are never measured here.
    for (actual, original) in rows.iter().zip(baseline) {
        assert_eq!(actual["id"], original["id"], "native result order");
        assert_ne!(
            actual["factsDebug"].as_str(),
            Some("None"),
            "native facts were lost for {}",
            actual["id"]
        );
        assert_eq!(
            actual["factsDebug"], original["factsDebug"],
            "complete native facts changed for {}",
            actual["id"]
        );
    }
    eprintln!(
        "captured and compared {} complete native fact rows",
        rows.len()
    );
    Ok(())
}
