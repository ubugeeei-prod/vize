//! Temporary source-bound observer; this file never enters the product PR.
use serde_json::{Value, json};
use std::fs;
use std::path::Path;
use vize_atelier_sfc::{
    SfcCompileOptions, SfcParseOptions, TemplateCompileOptions, compile_sfc, parse_sfc,
};
use vize_atelier_ssr::differential::compare_ssr_lanes;
use vize_atelier_ssr::{SsrCompilerOptions, compile_ssr};
use vize_l0::Allocator;

fn observe_raw(source: &str) -> Value {
    let pair = compare_ssr_lanes(source, &SsrCompilerOptions::default(), &Default::default());
    assert_eq!(pair.selected.result.code, pair.legacy.result.code);
    assert_eq!(pair.selected.result.preamble, pair.legacy.result.preamble);
    assert_eq!(pair.selected.result.map, pair.legacy.result.map);
    let allocator = Allocator::new();
    let (_, errors, result) = compile_ssr(&allocator, source);
    let diagnostics: Vec<_> = errors
        .into_iter()
        .map(|error| {
            json!({
                "code": error.code as u16, "message": error.message, "loc": error.loc,
            })
        })
        .collect();
    json!({"code":result.code.as_str(), "preamble":result.preamble.as_str(),
        "map":result.map.as_ref().map(|value| value.as_str()), "diagnostics":diagnostics})
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let output = std::env::args().nth(1).ok_or("output directory required")?;
    fs::create_dir_all(&output)?;
    let manifest_root = Path::new("tests/_fixtures/differential/compiler");
    let manifest: Value =
        serde_json::from_str(&fs::read_to_string(manifest_root.join("manifest.json"))?)?;
    let mut modules = Vec::new();
    let mut cases = manifest["cases"].as_array().ok_or("cases array")?.clone();
    cases.push(json!({ "id": "compiler/sfc/ssr-slot-native-scope", "adapters": { "legacy": "compiler-cli-ssr-v1" }, "inputs": { "root": "ssr-slot-native-scope" }, "reference": { "path": "" } }));
    for case in &cases {
        if case["adapters"]["legacy"].as_str() != Some("compiler-cli-ssr-v1") {
            continue;
        }
        let reference = case["reference"]["path"].as_str().ok_or("reference path")?;
        if !reference.is_empty()
            && !fs::read_to_string(manifest_root.join(reference))?.contains("_scopeId")
        {
            continue;
        }
        let root = case["inputs"]["root"].as_str().ok_or("input root")?;
        let input = manifest_root.join(root).join("Layout.vue.txt");
        let source = fs::read_to_string(&input)?;
        let parse = SfcParseOptions {
            filename: "Layout.vue".into(),
            ..Default::default()
        };
        let descriptor = parse_sfc(&source, parse.clone()).map_err(|error| format!("{error:?}"))?;
        let result = compile_sfc(
            &descriptor,
            SfcCompileOptions {
                parse,
                template: TemplateCompileOptions {
                    ssr: true,
                    ..Default::default()
                },
                ..Default::default()
            },
        );
        match result {
            Ok(result) => modules.push(json!({"id":case["id"], "input":input,
                "source":source, "previousReference":reference, "result":result})),
            Err(error) => modules.push(json!({"id":case["id"], "input":input,
                "source":source, "previousReference":reference, "error":format!("{error:?}")})),
        }
    }
    fs::write(
        Path::new(&output).join("modules.json"),
        serde_json::to_vec_pretty(&modules)?,
    )?;
    let mut raw = Vec::new();
    for cohort in ["fix-history", "fix-history-next"] {
        let directory = Path::new("crates/vize_atelier_ssr/tests/fixtures").join(cohort);
        let mut inputs = fs::read_dir(directory)?
            .map(|entry| entry.map(|e| e.path()))
            .collect::<Result<Vec<_>, _>>()?;
        inputs.sort();
        for input in inputs {
            if !input
                .file_name()
                .and_then(|name| name.to_str())
                .is_some_and(|name| name.ends_with(".input.txt"))
            {
                continue;
            }
            let source = fs::read_to_string(&input)?;
            let first = observe_raw(&source);
            let repeat = observe_raw(&source);
            assert_eq!(first, repeat);
            raw.push(json!({"cohort":cohort,"input":input,"source":source,"output":first,"repeatEquality":true}));
        }
    }
    fs::write(
        Path::new(&output).join("raw-histories.json"),
        serde_json::to_vec_pretty(&raw)?,
    )?;
    println!(
        "observed {} complete SFC modules and {} raw historical cases",
        modules.len(),
        raw.len()
    );
    Ok(())
}
