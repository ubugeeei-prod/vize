use crate::compile_script::ScriptCompileResult;
use crate::types::{PropsDestructure, SfcError};

/// Compile script setup with Vue's default reactive props destructuring.
pub fn compile_script_setup(
    content: &str,
    component_name: &str,
    is_vapor: bool,
    is_ts: bool,
    template_content: Option<&str>,
) -> Result<ScriptCompileResult, SfcError> {
    super::compiler::compile_script_setup_with_props_destructure(
        content,
        component_name,
        is_vapor,
        is_ts,
        template_content,
        PropsDestructure::True,
        None,
    )
}
