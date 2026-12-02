use vize_l0::{Allocator, Span, ensure_sufficient_stack};
use vize_l2::op as l2;
use vize_l3::op::{
    EdgeKind, EffectId, EffectScope, L3Ir, Op, OpId, OpKind, Phase, Region, RegionId, StateEdge,
};

use crate::{PartitionAnalysis, PartitionInfo, PartitionKind};

mod binding_operands;
mod classify;
mod operands;
mod render_expr;
use classify::{binding_kind, binding_partition, binding_span, region_span};

/// Result of one L2→L3 lowering.
#[derive(Debug)]
pub struct Lowered<'a> {
    /// Flat L3 program in the `built` phase.
    pub l3ir: L3Ir<'a>,
    /// Static/dynamic partition facts exported beside the program.
    pub partition: PartitionAnalysis<'a>,
}

/// Lower an L2 root region to an L3 program plus shared partition facts.
#[must_use]
pub fn lower<'a>(allocator: &'a Allocator, root: &l2::Region<'_>) -> Lowered<'a> {
    ensure_sufficient_stack(|| Cx::new(allocator).finish(root))
}

struct Cx<'a> {
    allocator: &'a Allocator,
    l3ir: L3Ir<'a>,
    partition: PartitionAnalysis<'a>,
    next_op: u32,
    next_region: u32,
    next_effect: u32,
    last_effectful: Option<OpId>,
}

impl<'a> Cx<'a> {
    fn new(allocator: &'a Allocator) -> Self {
        Self {
            allocator,
            l3ir: L3Ir::new(allocator, Phase::Built),
            partition: PartitionAnalysis::new(allocator),
            next_op: 0,
            next_region: 0,
            next_effect: 0,
            last_effectful: None,
        }
    }

    fn finish(mut self, root: &l2::Region<'_>) -> Lowered<'a> {
        let root_span = region_span(root, Span::new(0, 0));
        let root_id = self.mint_region();
        debug_assert_eq!(root_id, RegionId::ROOT);
        self.l3ir.push_region(Region::root(root_span));
        self.lower_ops(root, root_id, PartitionKind::Static);
        Lowered {
            l3ir: self.l3ir,
            partition: self.partition,
        }
    }

    fn lower_region(
        &mut self,
        region: &l2::Region<'_>,
        parent: RegionId,
        owner: OpId,
        fallback_span: Span,
        inherited: PartitionKind,
    ) -> RegionId {
        let id = self.mint_region();
        let span = region_span(region, fallback_span);
        self.l3ir
            .push_region(Region::child(id, parent, owner, span));
        self.lower_ops(region, id, inherited);
        id
    }

    fn lower_ops(
        &mut self,
        region: &l2::Region<'_>,
        target_region: RegionId,
        inherited: PartitionKind,
    ) {
        ensure_sufficient_stack(|| {
            let mut previous = None;
            for op in &region.ops {
                let id = self.lower_op(op, target_region, inherited);
                if let Some(from) = previous {
                    self.l3ir
                        .push_edge(StateEdge::new(from, id, EdgeKind::DomOrder));
                }
                previous = Some(id);
            }
        });
    }

    fn lower_op(
        &mut self,
        op: &l2::Op<'_>,
        target_region: RegionId,
        inherited: PartitionKind,
    ) -> OpId {
        match op {
            l2::Op::Element(element) => {
                let kind = inherited.join(PartitionKind::Static);
                let id = self.push_op(OpKind::InsertNode, target_region, element.span, kind);
                self.capture_element(id, element);
                self.lower_bindings(&element.bindings, target_region, id, inherited);
                self.lower_region(
                    &element.children,
                    target_region,
                    id,
                    element.span,
                    inherited,
                );
                id
            }
            l2::Op::Component(component) => {
                let kind = inherited.join(PartitionKind::Dynamic);
                let id = self.push_op(OpKind::CreateComponent, target_region, component.span, kind);
                self.capture_component(id, component);
                if let l2::ComponentCallee::DirectValue(value, _) = &component.callee {
                    let callee = self.push_op(
                        OpKind::EvaluateCallee,
                        target_region,
                        value.span,
                        PartitionKind::Dynamic,
                    );
                    self.add_operand(
                        callee,
                        vize_l3::operand::OperandRole::Value,
                        Some(id),
                        self.expression(Some(value.expression), value.span),
                    );
                }
                self.lower_bindings(&component.bindings, target_region, id, kind);
                self.lower_region(&component.children, target_region, id, component.span, kind);
                id
            }
            l2::Op::Text(text) => {
                let id = self.push_op(OpKind::SetText, target_region, text.span, inherited);
                self.capture_text(id, text.content, text.span, false);
                id
            }
            l2::Op::Interpolation(interpolation) => {
                let id = self.push_op(
                    OpKind::SetText,
                    target_region,
                    interpolation.span,
                    PartitionKind::Dynamic,
                );
                self.capture_interpolation(id, interpolation.expression);
                id
            }
            l2::Op::ChildValue(child) => {
                let id = self.push_op(
                    OpKind::SetChildValue,
                    target_region,
                    child.span,
                    PartitionKind::Dynamic,
                );
                self.capture_child_value(id, child.expression);
                id
            }
            l2::Op::RenderExpr(expression) => {
                self.lower_render_expr(expression, target_region, OpKind::RenderExpr)
            }
            l2::Op::RenderSlotProbeOnce(expression) => {
                self.lower_render_expr(expression, target_region, OpKind::RenderSlotProbeOnce)
            }
            l2::Op::DefaultSlotValue(expression) => {
                self.lower_render_expr(expression, target_region, OpKind::DefaultSlotValue)
            }
            l2::Op::SlotObjectProperties(expression) => {
                self.lower_render_expr(expression, target_region, OpKind::SlotObjectProperties)
            }
            l2::Op::SlotProbeLate(probe) | l2::Op::SlotProbeOnce(probe) => {
                let kind = if matches!(op, l2::Op::SlotProbeLate(_)) {
                    OpKind::SlotProbeLate
                } else {
                    OpKind::SlotProbeOnce
                };
                let id = self.push_op(kind, target_region, probe.span, PartitionKind::Dynamic);
                self.capture_child_value(id, probe.expression);
                id
            }
            l2::Op::Comment(comment) => {
                let id = self.push_op(OpKind::InsertNode, target_region, comment.span, inherited);
                self.capture_text(id, comment.content, comment.span, true);
                id
            }
            l2::Op::If(if_op) => {
                let id = self.push_op(
                    OpKind::If,
                    target_region,
                    if_op.span,
                    PartitionKind::Dynamic,
                );
                for branch in &if_op.branches {
                    let region = self.lower_region(
                        &branch.region,
                        target_region,
                        id,
                        branch.span,
                        PartitionKind::Dynamic,
                    );
                    self.capture_condition(id, region, branch.condition, branch.span);
                }
                id
            }
            l2::Op::For(for_op) => {
                let id = self.push_op(
                    OpKind::For,
                    target_region,
                    for_op.span,
                    PartitionKind::Dynamic,
                );
                self.capture_for(id, &for_op.binding);
                self.lower_region(
                    &for_op.region,
                    target_region,
                    id,
                    for_op.span,
                    PartitionKind::Dynamic,
                );
                // A host loop's `@empty` region is the op's second region, in
                // authored order like conditional branches.
                if let Some(empty) = for_op.host.as_ref().and_then(|host| host.empty.as_ref()) {
                    self.lower_region(
                        empty,
                        target_region,
                        id,
                        for_op.span,
                        PartitionKind::Dynamic,
                    );
                }
                id
            }
            l2::Op::And(and) => {
                // Structural transport only: no operand renders a falsy
                // `left`, so every native target refuses `ui.and` before L3.
                let id = self.push_op(OpKind::If, target_region, and.span, PartitionKind::Dynamic);
                self.lower_region(
                    &and.region,
                    target_region,
                    id,
                    and.span,
                    PartitionKind::Dynamic,
                );
                id
            }
            l2::Op::OriginalFor(for_op) => {
                // Structural transport only. The File-qualified original header has
                // no neutral operands; native admission requires collection/alias
                // facts and refuses this until an original L3 receipt joins them.
                let id = self.push_op(
                    OpKind::For,
                    target_region,
                    for_op.span,
                    PartitionKind::Dynamic,
                );
                self.lower_region(
                    &for_op.region,
                    target_region,
                    id,
                    for_op.span,
                    PartitionKind::Dynamic,
                );
                id
            }
            l2::Op::Slot(slot) => {
                let id = self.push_op(
                    OpKind::SlotOutlet,
                    target_region,
                    slot.span,
                    PartitionKind::Dynamic,
                );
                self.capture_slot(id, slot);
                self.lower_bindings(&slot.bindings, target_region, id, PartitionKind::Dynamic);
                self.lower_region(
                    &slot.fallback,
                    target_region,
                    id,
                    slot.span,
                    PartitionKind::Dynamic,
                );
                id
            }
        }
    }

    fn lower_bindings(
        &mut self,
        bindings: &[l2::BindingOp<'_>],
        target_region: RegionId,
        target: OpId,
        inherited: PartitionKind,
    ) {
        let mut previous = None;
        for binding in bindings {
            let span = binding_span(binding);
            let partition = inherited.join(binding_partition(binding));
            let id = self.push_op(binding_kind(binding), target_region, span, partition);
            self.capture_binding(id, target, binding);
            if let Some(from) = previous {
                self.l3ir
                    .push_edge(StateEdge::new(from, id, EdgeKind::DomOrder));
            }
            previous = Some(id);
        }
    }

    fn push_op(
        &mut self,
        kind: OpKind,
        region: RegionId,
        span: Span,
        partition: PartitionKind,
    ) -> OpId {
        let id = self.mint_op();
        let mut op = Op::new(id, kind, region, span);
        if partition.is_dynamic() {
            let effect = self.mint_effect();
            op = op.with_effect(effect);
            self.l3ir.push_effect(EffectScope {
                id: effect,
                owner: id,
                region,
                span,
            });
            if let Some(previous) = self.last_effectful {
                self.l3ir
                    .push_edge(StateEdge::new(previous, id, EdgeKind::EffectOrder));
            }
            self.last_effectful = Some(id);
        }
        self.l3ir.push_op(op);
        self.partition.push(PartitionInfo {
            op: id,
            kind: partition,
            span,
        });
        id
    }

    fn mint_op(&mut self) -> OpId {
        let id = OpId::new(self.next_op);
        self.next_op = self.next_op.saturating_add(1);
        id
    }

    fn mint_region(&mut self) -> RegionId {
        let id = RegionId::new(self.next_region);
        self.next_region = self.next_region.saturating_add(1);
        id
    }

    fn mint_effect(&mut self) -> EffectId {
        let id = EffectId::new(self.next_effect);
        self.next_effect = self.next_effect.saturating_add(1);
        id
    }
}
