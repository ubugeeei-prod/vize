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
    #[test]
    fn retained_slot_values_project_zero_roots_and_every_owned_region() {
        for (source, object, nested) in [
            ("() => value", false, false),
            ("{ get head() { return value; } }", true, false),
            ("() => <i>{value}</i>", false, true),
            ("{ head: () => <i>{value}</i> }", true, true),
        ] {
            let arena = Allocator::default();
            let whole = Span::new(0, source.len() as u32);
            let host = ExprRef::Js(JsExpr::parse_render_in(&arena, source, whole).unwrap());
            let mut builder = Builder::new(&arena, source).unwrap();
            let roots = |regions: &mut vize_l2::artifact::RenderExprBuilder<'_, '_>, _| {
                if nested {
                    let start = source.find("<i>").unwrap() as u32;
                    let end = source.find("</i>").unwrap() as u32 + 4;
                    let value = source.find("value").unwrap() as u32;
                    regions
                        .region(Span::new(start, end), |children, _| {
                            let span = Span::new(value, value + 5);
                            let value =
                                ExprRef::Js(JsExpr::parse_in(&arena, "value", span).unwrap());
                            children.child_value(value, span).unwrap();
                        })
                        .unwrap();
                }
            };
            if object {
                builder.slot_object_properties(host, whole, roots).unwrap();
            } else {
                builder.default_slot_value(host, whole, roots).unwrap();
            }
            let artifact = builder.finish().unwrap();
            let document = project_template_expression_document(artifact.root());
            assert_eq!(
                document.as_str(),
                if nested {
                    vize_l0::cstr!("{source}\nvalue")
                } else {
                    vize_l0::String::from(source)
                }
            );
            assert_eq!(document.links().len(), if nested { 2 } else { 1 });
        }
    }
}
