//! Retain the original composed-query control/child-value case after relocation.

use super::*;
use crate::decision::build_static_owner_decisions;
use vize_l0::{Allocator, Span, pass::NoRemarks};
use vize_l2::{
    artifact::Builder,
    expr::{ExprRef, JsExpr},
    provenance::NoProvenance,
};

#[test]
fn jsx_and_and_child_value_keep_their_original_decisions_and_ids() {
    let arena = Allocator::default();
    let source = "a && (b ? c : d)";
    let left = ExprRef::Js(JsExpr::parse_in(&arena, "a", Span::new(0, 1)).unwrap());
    let value = ExprRef::Js(JsExpr::parse_in(&arena, "b ? c : d", Span::new(6, 15)).unwrap());
    let mut builder = Builder::new(&arena, source).unwrap();
    builder
        .region()
        .and(left, Span::new(0, 16), |region, _| {
            region.child_value(value, Span::new(6, 15)).unwrap();
        })
        .unwrap();
    let artifact = builder.finish().unwrap();
    let joint = run(
        artifact.root(),
        artifact.node_count(),
        &mut NoProvenance,
        &mut NoRemarks,
    );
    assert_eq!(joint.op_visits, 2);
    assert_eq!(
        joint.complexity,
        complexity::run(artifact.root(), artifact.node_count())
    );
    let original = build_static_owner_decisions(artifact.root()).unwrap();
    assert_eq!(
        joint.static_owners.sorted_entries(),
        original.owners().sorted_entries()
    );
    let rows = &joint.complexity.contributions;
    assert_eq!((rows[0].op.unwrap().index(), rows[0].nesting), (0, 0));
    assert_eq!((rows[1].op.unwrap().index(), rows[1].nesting), (1, 1));
}
