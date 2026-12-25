//! L2 indexes consumed while projecting the lossless L1 structure.

use vize_ast::Namespace;
use vize_carton::FxHashMap;
use vize_ir_l2::expr::{ExprRef, JsExpr};
use vize_ir_l2::op::{BindingOp, DynamicName, Op, Region};
use vize_shared_lib::{Allocator, Span};

use super::LintTemplate;

#[derive(Clone, Copy)]
pub(super) struct ElementIdentity {
    start: u32,
    pub(super) namespace: Namespace,
}

/// The L2 facts one projection looks up by authored position.
pub(in crate::drawer) struct ProjectionIndex<'a> {
    allocator: &'a Allocator,
    pub(super) expressions: FxHashMap<(u32, u32), ExprRef<'a>>,
    elements: FxHashMap<u32, ElementIdentity>,
    legacy_slot_bindings: bool,
}

impl<'a> ProjectionIndex<'a> {
    pub(super) fn new(template: LintTemplate<'_, 'a>) -> Self {
        let mut expressions = std::vec::Vec::new();
        let mut elements = std::vec::Vec::new();
        collect_region(template.root, &mut expressions, &mut elements);
        let mut expression_index = FxHashMap::default();
        expression_index.reserve(expressions.len());
        for expression in expressions
            .into_iter()
            .chain(template.consumed_expressions.iter().copied())
        {
            let span = expression.span();
            expression_index
                .entry((span.start, span.end))
                .or_insert(expression);
        }
        let mut element_index = FxHashMap::default();
        element_index.reserve(elements.len());
        for identity in elements {
            element_index.entry(identity.start).or_insert(identity);
        }
        Self {
            allocator: template.allocator,
            expressions: expression_index,
            elements: element_index,
            legacy_slot_bindings: template.legacy_slot_bindings,
        }
    }

    pub(super) fn element(&self, start: u32) -> Option<ElementIdentity> {
        self.elements.get(&start).copied()
    }

    pub(in crate::drawer) const fn allocator(&self) -> &'a Allocator {
        self.allocator
    }

    pub(in crate::drawer) const fn legacy_slot_bindings(&self) -> bool {
        self.legacy_slot_bindings
    }

    pub(in crate::drawer) fn js_expression(
        &self,
        span: Span,
        cooked: &str,
    ) -> Option<&'a JsExpr<'a>> {
        match self.expressions.get(&(span.start, span.end)).copied() {
            Some(ExprRef::Js(expression)) if expression.source == cooked => Some(expression),
            _ => None,
        }
    }
}

fn collect_region<'a>(
    region: &Region<'a>,
    expressions: &mut std::vec::Vec<ExprRef<'a>>,
    elements: &mut std::vec::Vec<ElementIdentity>,
) {
    for op in &region.ops {
        match op {
            Op::Element(element) => {
                elements.push(ElementIdentity {
                    start: element.span.start,
                    namespace: match element.namespace {
                        vize_ir_l2::op::Namespace::Html => Namespace::Html,
                        vize_ir_l2::op::Namespace::Svg => Namespace::Svg,
                        vize_ir_l2::op::Namespace::MathMl => Namespace::MathMl,
                    },
                });
                collect_bindings(&element.bindings, expressions);
                collect_region(&element.children, expressions, elements);
            }
            Op::Component(component) => {
                elements.push(ElementIdentity {
                    start: component.span.start,
                    namespace: Namespace::Html,
                });
                collect_bindings(&component.bindings, expressions);
                collect_region(&component.children, expressions, elements);
            }
            Op::Interpolation(interpolation) | Op::ChildValue(interpolation) => {
                expressions.push(interpolation.expression);
            }
            Op::If(if_op) => {
                for branch in &if_op.branches {
                    expressions.extend(branch.condition);
                    collect_region(&branch.region, expressions, elements);
                }
            }
            Op::For(for_op) => {
                expressions.extend([for_op.binding.source, for_op.binding.value]);
                expressions.extend(for_op.binding.key);
                expressions.extend(for_op.binding.index);
                for region in for_op.regions() {
                    collect_region(region, expressions, elements);
                }
            }
            Op::And(and) => {
                expressions.push(and.left);
                collect_region(&and.region, expressions, elements);
            }
            Op::OriginalFor(for_op) => collect_region(&for_op.region, expressions, elements),
            Op::Slot(slot) => {
                collect_dynamic_name(slot.name, expressions);
                collect_bindings(&slot.bindings, expressions);
                collect_region(&slot.fallback, expressions, elements);
            }
            Op::Text(_) | Op::Comment(_) => {}
        }
    }
}

fn collect_bindings<'a>(bindings: &[BindingOp<'a>], expressions: &mut std::vec::Vec<ExprRef<'a>>) {
    for binding in bindings {
        match binding {
            BindingOp::Bind(binding) => {
                binding
                    .name
                    .into_iter()
                    .for_each(|name| collect_dynamic_name(name, expressions));
                expressions.extend(binding.value);
            }
            BindingOp::On(binding) => {
                binding
                    .name
                    .into_iter()
                    .for_each(|name| collect_dynamic_name(name, expressions));
                expressions.extend(binding.expression());
            }
            BindingOp::Model(model) => {
                expressions.extend([model.contract.read, model.contract.write]);
                model
                    .argument
                    .into_iter()
                    .for_each(|name| collect_dynamic_name(name, expressions));
            }
            BindingOp::SlotContent(slot) => {
                slot.name
                    .into_iter()
                    .for_each(|name| collect_dynamic_name(name, expressions));
                expressions.extend(slot.params);
            }
            BindingOp::SlotsObject(slots) => expressions.push(slots.value),
            BindingOp::VueDirective(directive) => {
                directive
                    .argument
                    .into_iter()
                    .for_each(|name| collect_dynamic_name(name, expressions));
                expressions.extend(directive.value);
            }
            BindingOp::VueCssBind(binding) => expressions.push(binding.value),
            BindingOp::VueSync(binding) => expressions.push(binding.value),
            BindingOp::VueSlotScope(binding) => expressions.extend(binding.params),
            BindingOp::VueMemo(binding) => expressions.push(binding.value),
            BindingOp::VueShow(binding) => expressions.push(binding.value),
            BindingOp::VueHtml(binding) => expressions.extend(binding.value),
            BindingOp::VueText(binding) => expressions.extend(binding.value),
            BindingOp::VueOnce(_) | BindingOp::VueCloak(_) => {}
        }
    }
}

fn collect_dynamic_name<'a>(name: DynamicName<'a>, expressions: &mut std::vec::Vec<ExprRef<'a>>) {
    if let DynamicName::Dynamic(expression) = name {
        expressions.push(expression);
    }
}
#[cfg(test)]
mod host_empty_tests;
