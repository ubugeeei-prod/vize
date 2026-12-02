//! The L2 walk that consumes partition facts in page order.

mod render_expr;

use vize_l0::{Allocator, Span, Vec};
use vize_l2::op as l2;
use vize_l2_to_l3::{PartitionAnalysis, PartitionKind};

use super::binding::{binding_kind, binding_payload, binding_span};
use super::payload::slot_name_payload;
use super::{
    SsrPartitionSummary, SsrSegmentSource as Source, SsrStringPayload, SsrStringPayloadKind,
    SsrStringPlan, SsrStringPlanError, SsrStringPlanErrorKind, SsrStringPlanLowering,
    SsrStringSegment, SsrStringSegmentKind as Kind,
};

pub(super) fn lower<'r, 'a>(
    allocator: &'a Allocator,
    root: &'r l2::Region<'a>,
    partition: &PartitionAnalysis<'_>,
) -> SsrStringPlanLowering<'r, 'a> {
    let mut cx = Cx {
        partition,
        next_fact: 0,
        plan: SsrStringPlan {
            segments: Vec::new_in(&allocator),
            partition: SsrPartitionSummary::default(),
        },
        errors: Vec::new_in(&allocator),
    };
    cx.lower_region(root);
    cx.finish()
}

struct Cx<'facts, 'r, 'a> {
    partition: &'facts PartitionAnalysis<'facts>,
    next_fact: usize,
    plan: SsrStringPlan<'r, 'a>,
    errors: Vec<'a, SsrStringPlanError>,
}

/// One segment's plan data before it is counted and pushed.
struct Planned<'r, 'a> {
    kind: Kind,
    partition: PartitionKind,
    span: Span,
    fact: u32,
    payload: Option<SsrStringPayload<'a>>,
    source: Source<'r, 'a>,
}

impl<'facts, 'r, 'a> Cx<'facts, 'r, 'a> {
    fn finish(mut self) -> SsrStringPlanLowering<'r, 'a> {
        while let Some(extra) = self.partition.ops.get(self.next_fact) {
            self.errors.push(SsrStringPlanError {
                kind: SsrStringPlanErrorKind::ExtraPartitionFact,
                fact_index: self.next_fact as u32,
                expected_span: extra.span,
                actual_span: Some(extra.span),
            });
            self.next_fact += 1;
        }
        SsrStringPlanLowering {
            plan: self.plan,
            errors: self.errors,
        }
    }

    fn lower_region(&mut self, region: &'r l2::Region<'a>) {
        for op in &region.ops {
            self.lower_op(op);
        }
    }

    fn lower_op(&mut self, op: &'r l2::Op<'a>) {
        match op {
            l2::Op::Element(element) => {
                let element: &'r l2::ElementOp<'a> = element;
                let (partition, fact) = self.consume_fact(element.span);
                let tag = Some(payload(SsrStringPayloadKind::TagName, element.tag));
                let source = Source::Element(element);
                self.push(
                    Kind::OpenElement,
                    partition,
                    element.span,
                    fact,
                    tag,
                    source,
                );
                self.lower_attached(&element.attributes, &element.bindings, partition, fact);
                self.lower_region(&element.children);
                self.push(
                    Kind::CloseElement,
                    partition,
                    element.span,
                    fact,
                    tag,
                    source,
                );
            }
            l2::Op::Component(component) => {
                let component: &'r l2::ComponentOp<'a> = component;
                let (partition, fact) = self.consume_fact(component.span);
                let name = component
                    .callee
                    .asset_name()
                    .map(|name| payload(SsrStringPayloadKind::ComponentName, name));
                let source = Source::Component(component);
                self.push(
                    Kind::Component,
                    partition,
                    component.span,
                    fact,
                    name,
                    source,
                );
                if let Some(callee) = component.callee.direct_value() {
                    let (partition, fact) = self.consume_fact(callee.span);
                    self.push(
                        Kind::ComponentCallee,
                        partition,
                        callee.span,
                        fact,
                        Some(payload(
                            SsrStringPayloadKind::Expression,
                            callee.expression.source(),
                        )),
                        Source::Callee(callee),
                    );
                }
                self.lower_attached(&component.attributes, &component.bindings, partition, fact);
                self.lower_region(&component.children);
                self.push(
                    Kind::CloseComponent,
                    partition,
                    component.span,
                    fact,
                    name,
                    source,
                );
            }
            l2::Op::Text(text) => {
                let (partition, fact) = self.consume_fact(text.span);
                let content = Some(payload(SsrStringPayloadKind::Text, text.content));
                self.push(
                    Kind::Text,
                    partition,
                    text.span,
                    fact,
                    content,
                    Source::Text(text),
                );
            }
            l2::Op::Interpolation(interpolation) => {
                let (partition, fact) = self.consume_fact(interpolation.span);
                let expression = interpolation.expression.source();
                self.push(
                    Kind::DynamicText,
                    partition,
                    interpolation.span,
                    fact,
                    Some(payload(SsrStringPayloadKind::Expression, expression)),
                    Source::Interpolation(interpolation),
                );
            }
            l2::Op::ChildValue(child)
            | l2::Op::SlotProbeLate(child)
            | l2::Op::SlotProbeOnce(child) => {
                let (_, fact) = self.consume_fact(child.span);
                self.errors.push(SsrStringPlanError {
                    kind: SsrStringPlanErrorKind::UnsupportedClientChildValue,
                    fact_index: fact,
                    expected_span: child.span,
                    actual_span: Some(child.span),
                });
            }
            l2::Op::Comment(comment) => {
                let (partition, fact) = self.consume_fact(comment.span);
                let content = Some(payload(SsrStringPayloadKind::Comment, comment.content));
                let source = Source::Comment(comment);
                self.push(
                    Kind::Comment,
                    partition,
                    comment.span,
                    fact,
                    content,
                    source,
                );
            }
            l2::Op::If(if_op) => {
                let if_op: &'r l2::IfOp<'a> = if_op;
                let (partition, fact) = self.consume_fact(if_op.span);
                let source = Source::If(if_op);
                self.push(Kind::If, partition, if_op.span, fact, None, source);
                // Branches are regions, not ops: they read the chain's fact.
                for branch in &if_op.branches {
                    let branch_source = Source::Branch(branch);
                    self.push(
                        Kind::Branch,
                        partition,
                        branch.span,
                        fact,
                        None,
                        branch_source,
                    );
                    self.lower_region(&branch.region);
                    self.push(
                        Kind::CloseBranch,
                        partition,
                        branch.span,
                        fact,
                        None,
                        branch_source,
                    );
                }
                self.push(Kind::CloseIf, partition, if_op.span, fact, None, source);
            }
            l2::Op::For(for_op) => {
                let for_op: &'r l2::ForOp<'a> = for_op;
                let (partition, fact) = self.consume_fact(for_op.span);
                if for_op.host.is_some() {
                    self.errors.push(SsrStringPlanError {
                        kind: SsrStringPlanErrorKind::UnsupportedHostFor,
                        fact_index: fact,
                        expected_span: for_op.span,
                        actual_span: Some(for_op.span),
                    });
                }
                let binding = Some(payload(
                    SsrStringPayloadKind::ForBinding,
                    for_op.binding.source.source(),
                ));
                let source = Source::For(for_op);
                self.push(Kind::For, partition, for_op.span, fact, binding, source);
                self.lower_region(&for_op.region);
                self.push(
                    Kind::CloseFor,
                    partition,
                    for_op.span,
                    fact,
                    binding,
                    source,
                );
                if let Some(empty) = for_op.empty_region() {
                    self.lower_region(empty);
                }
            }
            // A falsy `left` is a client child value.
            l2::Op::And(and) => {
                let (_, fact) = self.consume_fact(and.span);
                self.errors.push(SsrStringPlanError {
                    kind: SsrStringPlanErrorKind::UnsupportedClientChildValue,
                    fact_index: fact,
                    expected_span: and.span,
                    actual_span: Some(and.span),
                });
                self.lower_region(&and.region);
            }
            l2::Op::RenderExpr(host)
            | l2::Op::RenderSlotProbeOnce(host)
            | l2::Op::DefaultSlotValue(host)
            | l2::Op::SlotObjectProperties(host) => self.refuse_render_expr(host),
            l2::Op::OriginalFor(for_op) => {
                let (_, fact) = self.consume_fact(for_op.span);
                self.errors.push(SsrStringPlanError {
                    kind: SsrStringPlanErrorKind::UnsupportedOriginalFor,
                    fact_index: fact,
                    expected_span: for_op.span,
                    actual_span: Some(for_op.span),
                });
                self.lower_region(&for_op.region);
            }
            l2::Op::Slot(slot) => {
                let slot: &'r l2::SlotOp<'a> = slot;
                let (partition, fact) = self.consume_fact(slot.span);
                let name = slot_name_payload(&slot.name);
                let source = Source::Slot(slot);
                self.push(Kind::SlotOutlet, partition, slot.span, fact, name, source);
                self.lower_attached(&slot.attributes, &slot.bindings, partition, fact);
                self.lower_region(&slot.fallback);
                self.push(Kind::CloseSlot, partition, slot.span, fact, name, source);
            }
        }
    }

    /// Static attributes and attached bindings, interleaved in authored
    /// order. Bindings consume their own facts as they are reached.
    fn lower_attached(
        &mut self,
        attributes: &'r [l2::Attribute<'a>],
        bindings: &'r [l2::BindingOp<'a>],
        owner_partition: PartitionKind,
        owner_fact: u32,
    ) {
        let (mut attrs, mut binds) = (attributes.iter().peekable(), bindings.iter().peekable());
        loop {
            let attr_first = match (attrs.peek(), binds.peek()) {
                (Some(attr), Some(binding)) => attr.span.start <= binding_span(binding).start,
                (Some(_), None) => true,
                (None, Some(_)) => false,
                (None, None) => break,
            };
            if attr_first {
                let Some(attr) = attrs.next() else { break };
                let name = Some(payload(SsrStringPayloadKind::AttributeName, attr.name));
                self.push_planned(Planned {
                    kind: Kind::StaticAttribute,
                    partition: owner_partition,
                    span: attr.span,
                    fact: owner_fact,
                    payload: name,
                    source: Source::Attribute(attr),
                });
            } else {
                let Some(binding) = binds.next() else { break };
                let span = binding_span(binding);
                let (partition, fact) = self.consume_fact(span);
                self.push_planned(Planned {
                    kind: binding_kind(binding),
                    partition,
                    span,
                    fact,
                    payload: binding_payload(binding),
                    source: Source::Binding(binding),
                });
            }
        }
    }

    fn consume_fact(&mut self, expected_span: Span) -> (PartitionKind, u32) {
        let fact_index = self.next_fact;
        self.next_fact += 1;
        let Some(fact) = self.partition.ops.get(fact_index) else {
            self.errors.push(SsrStringPlanError {
                kind: SsrStringPlanErrorKind::MissingPartitionFact,
                fact_index: fact_index as u32,
                expected_span,
                actual_span: None,
            });
            return (PartitionKind::Dynamic, fact_index as u32);
        };
        if fact.span != expected_span {
            self.errors.push(SsrStringPlanError {
                kind: SsrStringPlanErrorKind::PartitionSpanMismatch,
                fact_index: fact_index as u32,
                expected_span,
                actual_span: Some(fact.span),
            });
        }
        (fact.kind, fact_index as u32)
    }

    fn push(
        &mut self,
        kind: Kind,
        partition: PartitionKind,
        span: Span,
        fact: u32,
        payload: Option<SsrStringPayload<'a>>,
        source: Source<'r, 'a>,
    ) {
        self.push_planned(Planned {
            kind,
            partition,
            span,
            fact,
            payload,
            source,
        });
    }

    fn push_planned(&mut self, planned: Planned<'r, 'a>) {
        let summary = &mut self.plan.partition;
        if planned.partition.is_dynamic() {
            summary.dynamic_segments = summary.dynamic_segments.saturating_add(1);
        } else {
            summary.static_segments = summary.static_segments.saturating_add(1);
        }
        self.plan.segments.push(SsrStringSegment {
            kind: planned.kind,
            partition: planned.partition,
            span: planned.span,
            fact: planned.fact,
            payload: planned.payload,
            source: planned.source,
        });
    }
}

const fn payload(kind: SsrStringPayloadKind, source: &str) -> SsrStringPayload<'_> {
    SsrStringPayload::new(kind, source)
}
