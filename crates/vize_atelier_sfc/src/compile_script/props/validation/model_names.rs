//! Validate model-name uniqueness from the existing setup analysis facts.

use crate::module_map::Runs;
use crate::script::ScriptAnalysisFacts;
use crate::types::SfcError;
use vize_carton::cstr;

pub(crate) fn validate(
    facts: &ScriptAnalysisFacts,
    block_start: usize,
    source: &str,
    prepared_runs: Option<&Runs>,
) -> Result<(), SfcError> {
    let Some(duplicate) = &facts.duplicate_model_name else {
        return Ok(());
    };
    let name = serde_json::Value::from(duplicate.name.as_str());
    Err(super::analysis_error(
        duplicate.span,
        cstr!("duplicate model name {name}"),
        "SCRIPT_SETUP_DUPLICATE_MODEL_NAME",
        block_start,
        source,
        prepared_runs,
    ))
}
