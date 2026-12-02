//! Retain declared operands without admitting new runtime probe operations.

use super::Retained;
use vize_l2::op::{ComponentOp, InterpolationOp};

impl<'s, 'a> Retained<'s, 'a> {
    pub(super) fn slot_probe(&mut self, probe: &InterpolationOp<'s>) {
        self.insert(probe.expression, false);
    }

    pub(super) fn callee(&mut self, component: &ComponentOp<'s>) {
        if let Some(callee) = component.callee.direct_value() {
            self.insert(callee.expression, false);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::Retained;
    use vize_carton::Allocator;
    use vize_l0::{Box, Span, Vec};
    use vize_l2::{
        artifact::Builder,
        expr::{ExprRef, JsExpr},
        op::{CalleeValue, ComponentCallee, ComponentChildren},
    };

    #[test]
    fn direct_callee_and_probe_keep_both_actual_retained_operands() {
        let output = Allocator::default();
        {
            let source_arena = Allocator::default();
            let source = "Chosen value";
            let callee = JsExpr::parse_in(&source_arena, "Chosen", Span::new(0, 6)).unwrap();
            let value = JsExpr::parse_in(&source_arena, "value", Span::new(7, 12)).unwrap();
            let mut builder = Builder::new(&source_arena, source).unwrap();
            builder
                .component_callee(
                    ComponentCallee::DirectValue(
                        Box::new_in(
                            CalleeValue {
                                expression: ExprRef::Js(callee),
                                span: callee.span,
                            },
                            &&source_arena,
                        ),
                        ComponentChildren::Slots,
                    ),
                    Vec::new_in(&&source_arena),
                    Span::new(0, 12),
                    |region, _| {
                        region
                            .slot_probe_once(ExprRef::Js(value), value.span)
                            .unwrap();
                    },
                )
                .unwrap();
            let tree = builder.finish().unwrap();
            let retained = Retained::collect(&output, tree.root());
            assert_eq!(retained.source.len(), 2);
            assert!(core::ptr::eq(
                *retained.source.get(&(0, 6)).unwrap(),
                callee
            ));
            assert!(core::ptr::eq(
                *retained.source.get(&(7, 12)).unwrap(),
                value
            ));
        }
        assert_eq!(output.alloc_str("after source"), "after source");
    }
}
