//! Exact BASE3 declaration inventory, used only by the private layout child.
use crate::markup::MarkupRuleRequirements;
use serde_json::{Value, json};
use std::mem::offset_of;

pub(super) fn capture() -> Value {
    let value = MarkupRuleRequirements::default();
    json!({"names":["original_element_syntax","original_jsx_template_phase","original_listener_syntax"],"offsets":[offset_of!(MarkupRuleRequirements, original_element_syntax),offset_of!(MarkupRuleRequirements, original_jsx_template_phase),offset_of!(MarkupRuleRequirements, original_listener_syntax)],"defaults":[value.original_element_syntax,value.original_jsx_template_phase,value.original_listener_syntax]})
}
