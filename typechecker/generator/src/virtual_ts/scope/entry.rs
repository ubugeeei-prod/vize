//! Generation of a template's scopes into one module.

use super::closures::emit_scope_closures;
use super::{ScopeGenerationOptions, ScopeMappings};
use crate::virtual_ts::expressions::align_retained_values;
use crate::virtual_ts::template_binding_access::TemplateBindingAccess;
use crate::virtual_ts::{VizeMapping, VizeSemanticLink};
use vize_semantic::Croquis;
use vize_semantic::script_parser::ScriptParses;

pub(crate) fn generate_scope_closures(
    ts: &mut crate::virtual_ts::TextBuf,
    (navigation, diagnostics): (&mut Vec<VizeMapping>, &mut Vec<VizeMapping>),
    semantic_links: &mut Vec<VizeSemanticLink>,
    summary: &Croquis,
    template_binding_access: &TemplateBindingAccess,
    template_offset: u32,
    (options, parses): (ScopeGenerationOptions<'_, '_>, Option<&ScriptParses<'_>>),
) {
    let template = options.template_ast.map(|root| root.source);
    emit_scope_closures(
        ts,
        &mut ScopeMappings::new(navigation, diagnostics, semantic_links),
        summary,
        template_binding_access,
        template_offset,
        (options, true, parses),
    );
    align_retained_values(ts, [navigation, diagnostics], template, template_offset);
}
