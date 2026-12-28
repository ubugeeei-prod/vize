//! The actual constrained annotation inference is a value-level call, not a
//! conditional assignability approximation. The latter defers on generic
//! parents and can reject an accepted annotation's body.

use super::super::emit::{emit_slot_annotation_parameter, split_slot_pattern_annotation};
use super::SlotTypes;
use crate::virtual_ts::types::VizeMapping;
use vize_carton::{String, cstr};
use vize_semantic::Croquis;

pub(super) fn slot_parameter_projection(
    ts: &mut crate::virtual_ts::TextBuf,
    indent: &str,
    summary: &Croquis,
    function_name: &str,
    slot_types: &SlotTypes,
    pattern: &str,
    diagnostic: Option<(&mut Vec<VizeMapping>, usize)>,
) -> (String, Option<usize>) {
    let Some((_, annotation)) = split_slot_pattern_annotation(pattern) else {
        return (slot_types.payload.clone(), None);
    };
    let mut binding = cstr!("{function_name}_annotation");
    while summary
        .scopes
        .iter()
        .any(|scope| scope.has_binding(&binding))
    {
        binding.push('_');
    }
    let start = emit_slot_annotation_parameter(
        ts,
        indent,
        &binding,
        &slot_types.member,
        annotation,
        diagnostic,
    );
    (cstr!("typeof {binding}[0]"), Some(start))
}

/// The non-nullable slot member `name` (a type) selects from the host
/// `binding`, under the payload helper's rules for `any` hosts and
/// `string`-typed names; a missing member is `any`, as the payload is.
pub(super) fn slot_member_type(binding: &str, name: &str) -> String {
    let non_nullable = crate::virtual_ts::generated_names::lib("NonNullable");
    let member = cstr!(
        "({{ [__K in keyof __H & {name}]-?: {non_nullable}<__H[__K]> }}[keyof __H & {name}] extends infer __M ? [__M] extends [never] ? any : __M : any)"
    );
    cstr!(
        "typeof {binding} extends infer __H ? 0 extends (1 & __H) ? any : string extends {name} ? (string extends keyof __H ? {member} : any) : {member} : never"
    )
}
