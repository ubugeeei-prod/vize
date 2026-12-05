//! Module-scope declaration emission for function mode.

use vize_carton::string_builder::TextBuf;
use vize_carton::{String, ToCompactString};

use super::super::erasure::Erasure;
use super::super::statement_sections::extract_script_sections;

type ScriptSections = (Vec<String>, Vec<String>, Vec<String>);

/// Split function-mode source while retaining runtime declarations only.
pub(super) fn extract(
    content: &str,
    mode: crate::types::PropsDestructure,
) -> Result<ScriptSections, crate::types::SfcError> {
    if mode == crate::types::PropsDestructure::False {
        return super::super::statement_sections::extract_nonreactive_props_sections(
            content, false, None, false, None,
        )
        .ok_or_else(|| crate::types::SfcError {
            message: "Unable to retain props destructure source.".into(),
            code: Some("SCRIPT_SETUP_SOURCE".into()),
            loc: None,
        });
    }
    Ok(extract_script_sections(content, false).unwrap_or_else(|| {
        let setup = content
            .lines()
            .filter(|line| !line.trim().is_empty())
            .map(|line| line.to_compact_string())
            .collect();
        (Vec::new(), setup, Vec::new())
    }))
}

pub(super) fn emit_module_scope(
    output: &mut TextBuf,
    declarations: &[String],
    erasure: Option<&mut Erasure>,
) {
    if let Some(erasure) = erasure.filter(|_| !declarations.is_empty()) {
        let (code, _) = erasure.statements(&declarations.join("\n"), false);
        output.push_str(code.trim_end());
        output.push('\n');
        return;
    }
    for declaration in declarations {
        output.push_str(declaration);
        output.push('\n');
    }
}
