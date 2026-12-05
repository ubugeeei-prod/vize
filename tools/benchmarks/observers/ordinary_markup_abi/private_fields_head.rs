//! Exact HEAD5 declaration inventory, used only by the private layout child.
use crate::markup::MarkupRuleRequirements;
use serde_json::{Value, json};
use std::mem::offset_of;

pub(super) fn capture() -> Value {
    let value = MarkupRuleRequirements::default();
    json!({"names":["original_element_syntax","original_jsx_template_phase","original_listener_syntax","source_headers_only","ordered_source_headers"],"offsets":[offset_of!(MarkupRuleRequirements, original_element_syntax),offset_of!(MarkupRuleRequirements, original_jsx_template_phase),offset_of!(MarkupRuleRequirements, original_listener_syntax),offset_of!(MarkupRuleRequirements, source_headers_only),offset_of!(MarkupRuleRequirements, ordered_source_headers)],"defaults":[value.original_element_syntax,value.original_jsx_template_phase,value.original_listener_syntax,value.source_headers_only,value.ordered_source_headers]})
}
