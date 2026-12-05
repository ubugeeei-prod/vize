//! Functional capture of the unchanged original 180 complete public packets.
#[path = "options_original_public_capture.rs"]
mod public;

use serde_json::{Value, json};
use std::{
    env,
    error::Error,
    fs,
    panic::{AssertUnwindSafe, catch_unwind},
};

fn main() -> Result<(), Box<dyn Error>> {
    let arguments = env::args().skip(1).collect::<Vec<_>>();
    let [case_path, output_path] = arguments.as_slice() else {
        return Err("usage: public_main <original-cases.json.txt> <output.json>".into());
    };
    let case_spec: Value = serde_json::from_slice(&fs::read(case_path)?)?;
    let filename = case_spec["filename"].as_str().ok_or("filename")?;
    assert_eq!(filename, "SharedProgram.vue");
    let cases = case_spec["cases"].as_array().ok_or("cases")?;
    let targets = case_spec["targets"].as_array().ok_or("targets")?;
    let maps = case_spec["sourceMaps"].as_array().ok_or("sourceMaps")?;
    assert_eq!(
        cases.len(),
        30,
        "the original 30 authored SFCs are required"
    );
    assert_eq!(case_spec["targets"], json!(["dom", "ssr", "vapor"]));
    assert_eq!(case_spec["sourceMaps"], json!([false, true]));
    let mut rows = Vec::new();
    for case in cases {
        for target in targets {
            let target = target.as_str().ok_or("target string")?;
            for source_map in maps {
                let source_map = source_map.as_bool().ok_or("source map bool")?;
                let row = match catch_unwind(AssertUnwindSafe(|| {
                    public::capture(case, filename, target, source_map)
                })) {
                    Ok(row) => row,
                    Err(payload) => {
                        let panic = payload.downcast_ref::<String>().cloned().or_else(|| {
                            payload
                                .downcast_ref::<&str>()
                                .map(|message| (*message).to_owned())
                        });
                        json!({
                            "id": case["id"], "target": target, "sourceMap": source_map,
                            "panic": panic.unwrap_or_else(|| "non-string panic payload".to_owned()),
                        })
                    }
                };
                rows.push(row);
                fs::write(
                    output_path,
                    serde_json::to_vec_pretty(&json!({
                        "schema": "vize.sfc.complete-public-result-capture", "version": 1,
                        "caseSpec": case_spec, "rows": rows,
                    }))?,
                )?;
            }
        }
    }
    assert_eq!(rows.len(), 180);
    assert!(
        rows.iter().all(|row| row.get("panic").is_none()),
        "public capture panicked; every available packet was retained"
    );
    eprintln!("captured {} complete public packets", rows.len());
    Ok(())
}
