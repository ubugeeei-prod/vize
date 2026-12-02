//! Retained expression ASTs for native generation.
//!
//! L2 parses each template expression once. The native route moves exactly the
//! admitted, non-reference ASTs into the output arena (a structural copy, not a
//! parse) and hands them to the shared generator as `js_ast`, so emitted
//! expressions are resolved from the retained tree instead of reparsed text.
//! Compound text parts were never parsed by L2; they take their single parse
//! here through L2's own admission rule. Anything the generator's retained
//! path cannot consume byte-equivalently stays on the legacy lane.

use oxc_allocator::CloneIn;
use oxc_allocator::HashMap;
use vize_atelier_core::{JsExpression, retained::js_module_compatible};
use vize_atelier_core::{RetainedJsAst, RetainedJsAstKind};
use vize_carton::{Allocator, Span, Vec};
use vize_l2::{
    expr::{ExprRef, JsExpr, OpaqueReason},
    op::{BindingOp, DynamicName, Op, Region},
};

mod render_expr;
mod slot_probe;

#[cfg(test)]
mod host_empty_tests;

pub(crate) struct Retained<'s, 'a> {
    allocator: &'a Allocator,
    // Arena tables: one compile owns them, so they never touch the heap.
    source: HashMap<'a, (u32, u32), &'s JsExpr<'s>>,
    parsed: HashMap<'a, (u32, u32), RetainedJsAst<'a>>,
    invalid_parse_rejected: bool,
}

impl<'s, 'a> Retained<'s, 'a> {
    pub(crate) fn new(allocator: &'a Allocator) -> Self {
        Self {
            allocator,
            source: HashMap::new_in(allocator.as_oxc()),
            parsed: HashMap::new_in(allocator.as_oxc()),
            invalid_parse_rejected: false,
        }
    }

    /// The output arena, which also holds the admitted native payload.
    pub(crate) const fn allocator(&self) -> &'a Allocator {
        self.allocator
    }

    /// Index every retained expression in positions the native route reads.
    pub(crate) fn collect(allocator: &'a Allocator, root: &'s Region<'s>) -> Self {
        let mut retained = Self::new(allocator);
        let mut pending = Vec::from_value_in(root, &allocator);
        while let Some(region) = pending.pop() {
            for op in &region.ops {
                match op {
                    Op::Element(element) => {
                        retained.bindings(&element.bindings);
                        pending.push(&element.children);
                    }
                    Op::Interpolation(interpolation) | Op::ChildValue(interpolation) => {
                        retained.insert(interpolation.expression, false)
                    }
                    Op::If(branches) => {
                        for branch in &branches.branches {
                            if let Some(condition) = branch.condition {
                                retained.insert(condition, false);
                            }
                            pending.push(&branch.region);
                        }
                    }
                    Op::And(and) => {
                        retained.insert(and.left, false);
                        pending.push(&and.region);
                    }
                    Op::RenderExpr(host) => retained.render_expr(host, &mut pending),
                    Op::SlotProbeLate(probe) | Op::SlotProbeOnce(probe) => {
                        retained.slot_probe(probe)
                    }
                    Op::RenderSlotProbeOnce(host) => retained.render_expr(host, &mut pending),
                    Op::DefaultSlotValue(host) | Op::SlotObjectProperties(host) => {
                        retained.render_expr(host, &mut pending)
                    }
                    Op::For(each) => {
                        retained.insert(each.binding.source, false);
                        pending.extend(each.regions());
                    }
                    // Original head expressions remain with their File owner.
                    Op::OriginalFor(each) => pending.push(&each.region),
                    Op::Component(component) => {
                        retained.callee(component);
                        retained.bindings(&component.bindings);
                        pending.push(&component.children);
                    }
                    Op::Slot(slot) => {
                        if let DynamicName::Dynamic(name) = slot.name {
                            retained.insert(name, true);
                        }
                        retained.bindings(&slot.bindings);
                        pending.push(&slot.fallback);
                    }
                    Op::Text(_) | Op::Comment(_) => {}
                }
            }
        }
        retained
    }

    fn bindings(&mut self, bindings: &'s [BindingOp<'s>]) {
        for binding in bindings {
            let name = match binding {
                BindingOp::SlotContent(slot) => slot.name,
                BindingOp::Bind(bind) => bind.name,
                BindingOp::On(on) => on.name,
                BindingOp::Model(model) => model.argument,
                _ => None,
            };
            if let Some(DynamicName::Dynamic(name)) = name {
                self.insert(name, true);
            }
            let value = match binding {
                BindingOp::Bind(bind) => bind.value,
                BindingOp::On(on) => on.expression(),
                BindingOp::Model(model) => Some(model.contract.read),
                BindingOp::VueShow(show) => Some(show.value),
                BindingOp::VueHtml(html) => html.value,
                BindingOp::VueText(text) => text.value,
                _ => None,
            };
            if let Some(value) = value {
                // A named v-bind reads a single identifier from the Vue
                // context, including property names such as `class`.
                let static_bind = matches!(binding, BindingOp::Bind(_))
                    && matches!(name, Some(DynamicName::Static(_)));
                self.insert(value, static_bind);
            }
        }
    }

    fn insert(&mut self, expression: ExprRef<'s>, allow_identifier: bool) {
        match expression {
            ExprRef::Js(js) => {
                self.source.insert((js.span.start, js.span.end), js);
            }
            ExprRef::Opaque(opaque) if opaque.reason == OpaqueReason::ParseRejected => {
                self.invalid_parse_rejected |=
                    !vize_l4::targets::dom::artifact::parse_rejected_expression_is_raw_js(
                        &expression,
                        allow_identifier,
                    );
            }
            ExprRef::Foreign(_) | ExprRef::Filter(_) | ExprRef::Opaque(_) => {}
        }
    }

    /// Rejected authored syntax is a compiler error. Other opaque classes are
    /// intentional and may still select the retained legacy lane later.
    pub(crate) const fn has_invalid_parse_rejection(&self) -> bool {
        self.invalid_parse_rejected
    }

    /// Parse a compound text part once, with L2's admission rule.
    pub(crate) fn parse(&mut self, text: &'a str, span: Span) -> bool {
        let Ok(ast) = JsExpr::parse_ast_in(self.allocator, text) else {
            return false;
        };
        let js = JsExpression {
            ast: &ast,
            raw: text,
        };
        let admitted = js_module_compatible(&js);
        if admitted {
            let js = RetainedJsAst {
                ast: self.allocator.alloc(RetainedJsAstKind::Expression(ast)),
                raw: text,
            };
            self.parsed.insert((span.start, span.end), js);
        }
        admitted
    }

    /// The retained AST describing exactly `text` at `span`, in the output
    /// arena, when the generator's retained resolver can consume it.
    pub(crate) fn expression(&self, text: &'a str, span: Span) -> Option<RetainedJsAst<'a>> {
        let key = (span.start, span.end);
        if let Some(js) = self.parsed.get(&key) {
            return (js.raw == text).then_some(*js);
        }
        let js = self.source.get(&key)?;
        if js.source != text {
            return None;
        }
        let oxc = self.allocator.as_oxc();
        let js = RetainedJsAst {
            ast: oxc.alloc(RetainedJsAstKind::Expression(js.ast.clone_in(oxc))),
            raw: text,
        };
        js_module_compatible(&js.as_expression()?).then_some(js)
    }
}
