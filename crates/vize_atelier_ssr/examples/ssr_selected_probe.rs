//! Local complete public two-lane observer; not a product route or budget.
use vize_atelier_ssr::differential::on_both_lanes;
use vize_atelier_ssr::{
    Allocator, CompilerError, SsrCodegenResult, SsrCompilerOptions, compile_ssr_with_options,
};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let input = std::env::args().nth(1).ok_or("input JSON path")?;
    let cases: Vec<serde_json::Value> = serde_json::from_str(&std::fs::read_to_string(input)?)?;
    let options = SsrCompilerOptions::default();
    for case in cases {
        let source = case["source"].as_str().ok_or("source string")?;
        let compile = || {
            let allocator = Allocator::new();
            let (_, diagnostics, result) =
                compile_ssr_with_options(&allocator, source, options.clone());
            // Match the established complete SSR history observer contract.
            // These exhaustive patterns require explicit handling of new fields.
            let SsrCodegenResult {
                code,
                preamble,
                map,
            } = result;
            let diagnostics = diagnostics
                .into_iter()
                .map(|error| {
                    let CompilerError { code, message, loc } = error;
                    serde_json::json!({ "code": code as u16, "message": message, "loc": loc })
                })
                .collect::<Vec<_>>();
            serde_json::json!({
                "code": code, "preamble": preamble,
                "map": map, "diagnostics": diagnostics,
            })
        };
        // The existing public harness records actual production verdicts and
        // compiles the same public entry again with the legacy walker pinned.
        let (selected, lane, legacy) = on_both_lanes(compile);
        let row = serde_json::json!({
            "id": case["id"], "source": source,
            "options": options, "optionsDebug": format!("{options:#?}"),
            "lane": lane, "selected": selected, "legacy": legacy,
        });
        // A later panic or interrupted case cannot erase earlier complete rows.
        println!("{}", serde_json::to_string(&row)?);
    }
    Ok(())
}
