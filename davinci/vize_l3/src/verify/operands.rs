use alloc::{collections::BTreeMap, vec::Vec};
use vize_l0::cstr;

use crate::op::{OpId, OpKind};
use crate::operand::{Operand, OperandRole};

use super::lookup::{Tables, contains, op, region};
use super::{Violation, ViolationCode};

/// Materialized lazily only when the existing operation walk sees a callee.
/// Ordinary programs retain their existing walks and allocate no new index.
pub(super) struct CalleeCounts {
    pub(super) by_op: BTreeMap<OpId, (usize, Option<OpId>)>,
    pub(super) by_target: BTreeMap<OpId, usize>,
}

pub(super) fn callee_counts(program: &Tables<'_, '_>) -> CalleeCounts {
    let mut counts = CalleeCounts {
        by_op: BTreeMap::new(),
        by_target: BTreeMap::new(),
    };
    for operand in &program.operands {
        if op(program, operand.op).is_some_and(|owner| owner.kind == OpKind::EvaluateCallee) {
            let entry = counts
                .by_op
                .entry(operand.op)
                .or_insert((0, operand.target));
            entry.0 += 1;
            if let Some(target) = operand.target {
                *counts.by_target.entry(target).or_default() += 1;
            }
        }
    }
    counts
}

pub(super) fn check(program: &Tables<'_, '_>, out: &mut Vec<Violation>) {
    for operand in &program.operands {
        if let Some(message) = invalid(program, operand) {
            out.push(Violation {
                code: ViolationCode::Operand,
                span: operand.value.span,
                message: cstr!(
                    "operand {} for {}: {message}",
                    operand.role.as_str(),
                    operand.op
                ),
            });
        }
    }
}

fn invalid(program: &Tables<'_, '_>, operand: &Operand<'_>) -> Option<&'static str> {
    let Some(owner) = op(program, operand.op) else {
        return Some("owner does not resolve");
    };
    if (operand.role == OperandRole::ChildValue)
        != matches!(
            owner.kind,
            OpKind::SetChildValue
                | OpKind::RenderExpr
                | OpKind::SlotProbeLate
                | OpKind::SlotProbeOnce
                | OpKind::RenderSlotProbeOnce
                | OpKind::DefaultSlotValue
                | OpKind::SlotObjectProperties
        )
    {
        return Some("child-value operand must belong exactly to its child-value operation");
    }
    if !operand.value.is_well_formed() {
        return Some("malformed value");
    }
    if owner.kind == OpKind::EvaluateCallee {
        if operand.role != OperandRole::Value {
            return Some("callee evaluation has only its retained value operand");
        }
        if matches!(
            operand.value.kind,
            crate::operand::ValueKind::Absent
                | crate::operand::ValueKind::Literal
                | crate::operand::ValueKind::NativeHandler
        ) {
            return Some("callee evaluation requires its retained expression dialect");
        }
        if !operand
            .target
            .and_then(|target| op(program, target))
            .is_some_and(|target| target.kind == OpKind::CreateComponent)
        {
            return Some("callee evaluation must target its component call header");
        }
    }
    if matches!(
        operand.role,
        OperandRole::ComponentAttributeSelector | OperandRole::ComponentBindingSelector
    ) && (owner.kind != OpKind::CreateComponent
        || operand.value.kind != crate::operand::ValueKind::Literal
        || operand.value.text.parse::<usize>().is_err())
    {
        return Some("component selector must be the explicit index on its call header");
    }
    if operand.role == OperandRole::ComponentResolution
        && (owner.kind != OpKind::CreateComponent
            || operand.value.kind != crate::operand::ValueKind::Literal
            || !matches!(operand.value.text, "resolved-asset" | "runtime-fragment"))
    {
        return Some("component resolution must be an explicit policy on its call header");
    }
    if operand.role == OperandRole::ComponentChildren
        && (owner.kind != OpKind::CreateComponent
            || operand.value.kind != crate::operand::ValueKind::Literal
            || !matches!(operand.value.text, "slots" | "array"))
    {
        return Some("component children must be an explicit policy on its call header");
    }
    if let Some(handler) = operand.value.native_handler
        && (owner.kind != OpKind::SetEvent
            || operand.role != OperandRole::Value
            || handler.node().index() != owner.id.index())
    {
        return Some("native handler must be the value of its actual attached event node");
    }
    if !contains(owner.span, operand.value.span) {
        return Some("value span escapes owner");
    }
    let attribute = matches!(
        operand.role,
        OperandRole::Attribute | OperandRole::ModelAttribute
    );
    if operand.name.is_some() != attribute {
        return Some("attribute name must occur exactly on attribute roles");
    }
    if !operand.role.accepts_target(operand.target.is_some()) {
        return Some("target presence does not match operand role");
    }
    if let Some(target_id) = operand.target {
        let Some(target) = op(program, target_id) else {
            return Some("target does not resolve");
        };
        if target_id == owner.id
            || target.region != owner.region
            || !contains(target.span, owner.span)
            || !matches!(
                target.kind,
                OpKind::InsertNode | OpKind::CreateComponent | OpKind::SlotOutlet
            )
        {
            return Some("target is not a containing materialized operation in the same region");
        }
    }
    if operand.role == OperandRole::Condition {
        let Some(branch) = operand.region.and_then(|id| region(program, id)) else {
            return Some("condition branch does not resolve");
        };
        if owner.kind != OpKind::If
            || branch.owner != Some(owner.id)
            || branch.parent != Some(owner.region)
            || operand.target.is_some()
        {
            return Some("condition branch must be owned by its if operation");
        }
    } else if operand.region.is_some() {
        return Some("only condition operands may reference a branch");
    }
    None
}
