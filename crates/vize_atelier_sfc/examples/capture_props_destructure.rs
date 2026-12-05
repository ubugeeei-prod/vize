//! Temporary source-bound observer; this file never enters the product PR.
#[path = "../tests/support/fix_history_map_diagnostic_options.rs"]
mod fix_history_map_diagnostic_options;
#[path = "../tests/support/fix_history_map_diagnostics.rs"]
mod fix_history_map_diagnostics;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let directory = std::path::PathBuf::from(std::env::args().nth(1).ok_or("output directory")?);
    let first = fix_history_map_diagnostics::observe()?;
    let repeated = fix_history_map_diagnostics::observe()?;
    assert_eq!(first, repeated, "complete public observation must repeat exactly");
    assert_eq!(first["cases"].as_array().ok_or("cases")?.len(), fix_history_map_diagnostics::CASE_IDS.len());
    std::fs::write(directory.join("map-diagnostic.first.json"), serde_json::to_vec_pretty(&first)?)?;
    std::fs::write(directory.join("map-diagnostic.repeat.json"), serde_json::to_vec_pretty(&repeated)?)?;
    Ok(())
}
