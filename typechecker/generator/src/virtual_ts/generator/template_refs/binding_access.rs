//! Template binding access that sees the setup bindings captured for ref unwrapping.

use vize_semantic::Croquis;

use super::TemplateRefUnwraps;
use crate::virtual_ts::scope::ScopeGenerationOptions;
use crate::virtual_ts::template_binding_access::TemplateBindingAccess;

impl TemplateRefUnwraps {
    pub(in crate::virtual_ts::generator) fn binding_access<'a>(
        &'a self,
        parses: Option<&vize_semantic::script_parser::ScriptParses<'_>>,
        summary: &'a Croquis,
        options: &ScopeGenerationOptions<'a, '_>,
    ) -> TemplateBindingAccess<'a> {
        let mut access = TemplateBindingAccess::for_template(parses, summary, options);
        access.setup_ref_captures = &self.setup_bindings;
        access.written_plain_unions = &self.written_plain_unions;
        access
    }
}
