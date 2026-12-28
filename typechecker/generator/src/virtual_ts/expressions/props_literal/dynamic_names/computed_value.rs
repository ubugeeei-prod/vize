//! Scope-aware computed payload expressions with authored receiver mappings.

use super::computed_comments::{SuppressionPolicy, mask_suppression_directives};
use crate::virtual_ts::expressions::{
    component_props::ComponentPropSource, instance_rewrite::rewrite_computed_payload,
    prop_sources::append_prop_value,
};
use crate::virtual_ts::template_binding_access::TemplateBindingAccess;
use crate::virtual_ts::types::{VizeMapping, VizeSubSpan};
use std::ops::Range;
use vize_semantic::ScopeId;

pub(super) fn append_computed_value(
    ts: &mut crate::virtual_ts::TextBuf,
    expression: &str,
    source: Option<Range<usize>>,
    bindings: &TemplateBindingAccess,
    context: ComponentPropSource<'_>,
    scope: ScopeId,
    policy: SuppressionPolicy,
) -> (Range<usize>, Vec<VizeSubSpan>) {
    let bindings = bindings.for_scope(scope);
    let policy = if source.is_some() {
        policy
    } else {
        SuppressionPolicy::MaskAll
    };
    if let Some(rewritten) = rewrite_computed_payload(expression, &bindings, context.scopes) {
        let sanitized = mask_suppression_directives(rewritten.code.as_str(), policy);
        let generated = append_prop_value(ts, sanitized.as_ref());
        let sub_spans = source.map_or_else(Vec::new, |source| {
            for prefix in &rewritten.diagnostic_prefixes {
                // The source window may be entity-encoded. Unlike navigation
                // runs in the enclosing mapping, these receiver-only anchors
                // are stored independently and need their own authored offsets.
                let authored = context.template.and_then(|template| {
                    let offset = context.offset as usize;
                    let raw = template
                        .get(source.start.checked_sub(offset)?..source.end.checked_sub(offset)?)?;
                    vize_parser::patterns::attribute_source_span(
                        raw,
                        expression,
                        oxc_span::Span::new(prefix.source.start as u32, prefix.source.end as u32),
                    )
                });
                if let Some(authored) = authored {
                    bindings.record_instance_diagnostic_prefix(VizeMapping::new(
                        generated.start + prefix.generated.start
                            ..generated.start + prefix.generated.end,
                        source.start + authored.start as usize
                            ..source.start + authored.end as usize,
                    ));
                }
            }
            rewritten
                .segments
                .into_iter()
                .map(|segment| VizeSubSpan {
                    gen_range: generated.start + segment.generated.start
                        ..generated.start + segment.generated.end,
                    src_range: source.start + segment.source.start
                        ..source.start + segment.source.end,
                })
                .collect()
        });
        return (generated, sub_spans);
    }
    let sanitized = mask_suppression_directives(expression, policy);
    let generated = append_prop_value(ts, sanitized.as_ref());
    let sub_spans = source.map_or_else(Vec::new, |source| {
        vec![VizeSubSpan {
            gen_range: generated.clone(),
            src_range: source,
        }]
    });
    (generated, sub_spans)
}
