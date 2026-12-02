//! Project host syntax and its owned regions without refining host constness.

use super::{EmitDocument, ExprDialect, project_expr, project_region};
use vize_l2::op::RenderExprOp;

pub(super) fn project<D: ExprDialect>(
    document: &mut EmitDocument,
    dialect: &D,
    host: &RenderExprOp<'_>,
) {
    project_expr(document, dialect, host.expression);
    for region in &host.regions {
        project_region(document, dialect, &region.region);
    }
}

#[cfg(test)]
mod tests {
    use super::super::project_template_expression_document;
    use vize_l0::{Allocator, Span};
    use vize_l2::{
        artifact::Builder,
        expr::{ExprRef, JsExpr},
    };

    #[test]
    fn host_and_lazy_region_values_keep_their_authored_mapping_rows() {
        let arena = Allocator::default();
        let source = "choose(<p>{value}</p>)";
        let whole = Span::new(0, source.len() as u32);
        let host = ExprRef::Js(JsExpr::parse_render_in(&arena, source, whole).unwrap());
        let value = ExprRef::Js(JsExpr::parse_in(&arena, "value", Span::new(11, 16)).unwrap());
        let mut builder = Builder::new(&arena, source).unwrap();
        builder
            .region()
            .render_expr(host, whole, |regions, _| {
                regions
                    .region(Span::new(7, 21), |children, _| {
                        children.child_value(value, Span::new(10, 17)).unwrap();
                    })
                    .unwrap();
            })
            .unwrap();
        let artifact = builder.finish().unwrap();
        let document = project_template_expression_document(artifact.root());
        assert_eq!(document.as_str(), "choose(<p>{value}</p>)\nvalue");
        assert_eq!(document.links().len(), 2);
    }
}
