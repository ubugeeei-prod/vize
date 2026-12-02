//! Project each authored operand once; runtime probe uses stay in semantic IR.

use super::{EmitDocument, ExprDialect, project_expr};
use vize_l2::op::{ComponentOp, InterpolationOp};

pub(super) fn project<D: ExprDialect>(
    document: &mut EmitDocument,
    dialect: &D,
    probe: &InterpolationOp<'_>,
) {
    project_expr(document, dialect, probe.expression);
}

#[cfg(test)]
mod tests {
    use super::super::project_template_expression_document;
    use vize_l0::{Allocator, Box, Span, Vec};
    use vize_l2::{
        artifact::Builder,
        expr::{ExprRef, JsExpr},
        op::{CalleeValue, ComponentCallee, ComponentChildren},
    };

    #[test]
    fn a_direct_callee_projects_before_its_independent_prop_operand() {
        let arena = Allocator::default();
        let source = "<ui.Target {...value}/>";
        let target = ExprRef::Js(JsExpr::parse_in(&arena, "ui.Target", Span::new(1, 10)).unwrap());
        let value = ExprRef::Js(JsExpr::parse_in(&arena, "value", Span::new(15, 20)).unwrap());
        let mut builder = Builder::new(&arena, source).unwrap();
        builder
            .component_callee(
                ComponentCallee::DirectValue(
                    Box::new_in(
                        CalleeValue {
                            expression: target,
                            span: target.span(),
                        },
                        &&arena,
                    ),
                    ComponentChildren::Array,
                ),
                Vec::new_in(&&arena),
                Span::new(0, 23),
                |region, _| {
                    region.spread(value, Span::new(11, 21)).unwrap();
                },
            )
            .unwrap();
        let tree = builder.finish().unwrap();
        let document = project_template_expression_document(tree.root());
        assert_eq!(document.as_str(), "ui.Target\nvalue");
        assert_eq!(document.links().len(), 2);
    }

    #[test]
    fn explicit_probe_modes_keep_one_authored_expression_projection() {
        let arena = Allocator::default();
        let span = Span::new(0, 5);
        let value = ExprRef::Js(JsExpr::parse_in(&arena, "value", span).unwrap());
        for late in [false, true] {
            let mut builder = Builder::new(&arena, "value").unwrap();
            if late {
                builder.slot_probe_late(value, span).unwrap();
            } else {
                builder.slot_probe_once(value, span).unwrap();
            }
            let tree = builder.finish().unwrap();
            let document = project_template_expression_document(tree.root());
            assert_eq!(document.as_str(), "value");
            assert_eq!(document.links().len(), 1);
        }
    }
}

pub(super) fn project_callee<D: ExprDialect>(
    document: &mut EmitDocument,
    dialect: &D,
    component: &ComponentOp<'_>,
) {
    if let Some(callee) = component.callee.direct_value() {
        project_expr(document, dialect, callee.expression);
    }
}
