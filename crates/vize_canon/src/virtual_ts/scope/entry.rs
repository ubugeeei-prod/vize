//! Generation of a template's scopes into one module.

use super::closures::emit_scope_closures;
use super::{ScopeGenerationOptions, ScopeMappings};
use crate::virtual_ts::VizeSemanticLink;
use crate::virtual_ts::expressions::align_retained_values;
use crate::virtual_ts::template_binding_access::TemplateBindingAccess;
use vize_croquis::Croquis;
use vize_croquis::script_parser::ScriptParses;

pub(crate) fn generate_scope_closures(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut ScopeMappings<'_>,
    semantic_links: &mut Vec<VizeSemanticLink>,
    summary: &Croquis,
    template_binding_access: &TemplateBindingAccess,
    template_offset: u32,
    (options, parses): (ScopeGenerationOptions<'_, '_>, Option<&ScriptParses<'_>>),
) -> bool {
    let template = options.template_ast.map(|root| root.source);
    let needs_key_vnode_import = emit_scope_closures(
        ts,
        mappings,
        semantic_links,
        summary,
        template_binding_access,
        template_offset,
        (options, true, parses),
    );
    align_retained_values(
        ts,
        [mappings.navigation, mappings.diagnostics],
        template,
        template_offset,
    );
    needs_key_vnode_import
}
