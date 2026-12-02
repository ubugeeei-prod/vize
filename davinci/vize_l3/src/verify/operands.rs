use alloc::{collections::BTreeMap, vec::Vec};
use vize_l0::{Span, String, cstr};

use crate::op::{OpId, OpKind};
use crate::operand::{Operand, OperandRole};

use super::lookup::{Tables, contains, op, op_index, region};
use super::{Violation, ViolationCode};

/// Materialized only when an existing walk sees a direct callee or new policy.
/// Ordinary programs retain their existing walks and allocate no new index.
pub(super) struct CalleeCounts {
    pub(super) by_op: BTreeMap<OpId, (usize, Option<OpId>)>,
    pub(super) by_target: BTreeMap<OpId, usize>,
    // Keyed by actual operation position, not operand order or sparse ids.
    headers: BTreeMap<usize, Header>,
}

#[derive(Clone, Copy)]
enum Resolution {
    Asset,
    Fragment,
}
struct Header {
    id: OpId,
    span: Span,
    tags: usize,
    children: usize,
    resolutions: usize,
    resolution: Option<Resolution>,
    selectors: usize,
    active: bool,
}

impl CalleeCounts {
    fn header(&mut self, program: &Tables<'_, '_>, id: OpId) -> Option<&mut Header> {
        let index = op_index(program, id)?;
        let owner = program.ops.get(index)?;
        if owner.kind != OpKind::CreateComponent {
            return None;
        }
        Some(self.headers.entry(index).or_insert(Header {
            id,
            span: owner.span,
            tags: 0,
            children: 0,
            resolutions: 0,
            resolution: None,
            selectors: 0,
            active: false,
        }))
    }
}

pub(super) fn callee_counts(program: &Tables<'_, '_>) -> CalleeCounts {
    let mut counts = CalleeCounts {
        by_op: BTreeMap::new(),
        by_target: BTreeMap::new(),
        headers: BTreeMap::new(),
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
                if let Some(header) = counts.header(program, target) {
                    header.active = true;
                }
            }
        }
        if matches!(
            operand.role,
            OperandRole::Tag
                | OperandRole::ComponentResolution
                | OperandRole::ComponentChildren
                | OperandRole::ComponentAttributeSelector
                | OperandRole::ComponentBindingSelector
        ) && let Some(header) = counts.header(program, operand.op)
        {
            match operand.role {
                OperandRole::Tag => header.tags += 1,
                OperandRole::ComponentChildren => {
                    header.children += 1;
                    header.active = true;
                }
                OperandRole::ComponentResolution => {
                    header.resolutions += 1;
                    header.active = true;
                    header.resolution = match operand.value.text {
                        "resolved-asset" => Some(Resolution::Asset),
                        "runtime-fragment" => Some(Resolution::Fragment),
                        _ => None,
                    };
                }
                OperandRole::ComponentAttributeSelector | OperandRole::ComponentBindingSelector => {
                    header.selectors += 1
                }
                _ => {}
            }
        }
    }
    counts
}

pub(super) fn check(
    program: &Tables<'_, '_>,
    counts: &mut Option<CalleeCounts>,
    out: &mut Vec<Violation>,
) {
    for operand in &program.operands {
        if matches!(
            operand.role,
            OperandRole::ComponentResolution | OperandRole::ComponentChildren
        ) {
            let _ = counts.get_or_insert_with(|| callee_counts(program));
        }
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
    if let Some(counts) = counts {
        for header in counts.headers.values().filter(|header| header.active) {
            let direct = counts.by_target.get(&header.id).copied().unwrap_or(0);
            if let Some(message) = invalid_header(header, direct) {
                out.push(Violation {
                    code: ViolationCode::Operand,
                    span: header.span,
                    message,
                });
            }
        }
    }
}

fn invalid_header(header: &Header, direct: usize) -> Option<String> {
    let id = header.id;
    if header.children != 1 {
        return Some(cstr!(
            "component header {id} requires exactly one component-children operand (found {})",
            header.children
        ));
    }
    if header.resolutions > 1 {
        return Some(cstr!(
            "component header {id} requires exactly one component-resolution operand (found {})",
            header.resolutions
        ));
    }
    if direct > 0 && header.resolutions != 0 {
        return Some(cstr!(
            "direct callee header {id} must not have component-resolution operands"
        ));
    }
    if direct == 0 && header.resolutions == 0 {
        return Some(cstr!(
            "component header {id} has children policy without direct callee or explicit resolution"
        ));
    }
    if header.selectors != 0 {
        return Some(cstr!(
            "explicit callee header {id} must not have framework-selector operands"
        ));
    }
    if direct > 0 && header.tags != 0 {
        return Some(cstr!(
            "direct callee header {id} must not have tag operands"
        ));
    }
    match header.resolution {
        Some(Resolution::Asset) if header.tags != 1 => Some(cstr!(
            "resolved-asset header {id} requires exactly one tag operand (found {})",
            header.tags
        )),
        Some(Resolution::Fragment) if header.tags != 0 => Some(cstr!(
            "runtime-fragment header {id} must not have tag operands"
        )),
        _ => None,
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
