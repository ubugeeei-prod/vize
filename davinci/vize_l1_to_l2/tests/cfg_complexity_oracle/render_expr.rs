//! A lazy JSX root's own decisions are counted once, independently of its host.

use vize_l0::{Allocator, Span, Vec};
use vize_l2::{
    analysis::template_complexity,
    artifact::Builder,
    dump::Page,
    expr::{ExprRef, JsExpr},
    op::Namespace,
};

#[test]
fn host_and_lazy_child_keep_separate_decision_owners() {
    let a = &Allocator::default();
    let source = "flag && <b>{x ? y : z}</b>";
    let whole = Span::new(0, 26);
    let root = Span::new(8, 26);
    let child = Span::new(12, 21);
    let host = ExprRef::Js(JsExpr::parse_render_in(a, source, whole).unwrap());
    let value = ExprRef::Js(JsExpr::parse_in(a, "x ? y : z", child).unwrap());
    let mut builder = Builder::new(a, source).unwrap();
    builder
        .region()
        .render_expr(host, whole, |regions, _| {
            regions
                .region(root, |children, _| {
                    children
                        .element(
                            "b",
                            Namespace::Html,
                            Vec::new_in(&a),
                            root,
                            |children, _| {
                                children.child_value(value, child).unwrap();
                            },
                        )
                        .unwrap();
                })
                .unwrap();
        })
        .unwrap();
    let artifact = builder.finish().unwrap();
    let actual = super::runner::production(&template_complexity::run(
        artifact.root(),
        artifact.node_count(),
    ));
    let independent = super::spec::evaluate(&Page::of(&artifact.root().ops), source);
    assert_eq!(actual, independent);
    assert_eq!(
        independent,
        super::spec::Naive {
            cyclomatic: 3,
            cognitive: 2,
            unknown: 0,
            max_nesting: 0,
            rows: vec![
                super::spec::Row {
                    start: 0,
                    end: 26,
                    kind: "logical",
                    op: Some(0),
                    nesting: 0,
                    cyclomatic: 1,
                    cognitive: 1,
                },
                super::spec::Row {
                    start: 12,
                    end: 21,
                    kind: "conditional",
                    op: Some(2),
                    nesting: 0,
                    cyclomatic: 1,
                    cognitive: 1,
                },
            ],
        }
    );
}
