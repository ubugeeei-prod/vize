use oxc_ast::ast::{Expression, SimpleAssignmentTarget};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in crate::rules::vue::no_mutating_props) enum ScriptPropMutationKind {
    Direct,
    Deep,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum PropBindingKind {
    Object,
    Value,
    SetupObject,
    SetupValue,
    SetupRest,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum MutationOperation {
    Assign,
    MutatingCall,
}

pub(super) fn script_mutation_kind(
    binding_kind: PropBindingKind,
    operation: MutationOperation,
    member_depth: u8,
) -> Option<ScriptPropMutationKind> {
    use MutationOperation::{Assign, MutatingCall};
    use PropBindingKind::{Object, SetupObject, SetupRest, SetupValue, Value};
    use ScriptPropMutationKind::{Deep, Direct};

    match (binding_kind, operation, member_depth) {
        // Normal parameters can be rebound, and rest owns its copied fields.
        (SetupObject | SetupValue, Assign, 0)
        | (SetupRest, Assign, 0 | 1)
        | (SetupRest, MutatingCall, 0) => None,
        (Object | SetupObject, Assign, 0 | 1)
        | (Object | SetupObject, MutatingCall, 0)
        | (Value, Assign, 0) => Some(Direct),
        _ => Some(Deep),
    }
}

/// Only zero, one or multiple members affect the shallow mutation policy.
/// Inspect the parsed target so parentheses and TS assertions preserve depth.
pub(super) fn expression_member_depth(mut expression: &Expression<'_>) -> u8 {
    let mut depth = 0;
    while depth < 2 {
        expression = expression.get_inner_expression();
        let Some(member) = expression.as_member_expression() else {
            break;
        };
        depth += 1;
        expression = member.object();
    }
    depth
}

pub(super) fn assignment_member_depth(target: &SimpleAssignmentTarget<'_>) -> u8 {
    if target.is_member_expression() {
        1 + expression_member_depth(target.to_member_expression().object()).min(1)
    } else {
        target.get_expression().map_or(0, expression_member_depth)
    }
}
