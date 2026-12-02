//! Live role checks stay distinct from strict historical raw transport checks.

#[cfg(debug_assertions)]
use std::panic::{AssertUnwindSafe, catch_unwind};
use vize_l0::{
    Allocator, Span,
    pass::{Fusability, PassDesc, PassEvent, PassKind, Pipeline, Preserved},
};
use vize_l2::{
    artifact::{Builder, L2TemplateParts, validate_current},
    dump::Page,
    expr::{ExprRef, JsExpr},
    verify::{Rigor, VerifyObserver, ViolationCode, verify},
};

#[cfg(debug_assertions)]
use vize_l0::{id::NodeId, side_table::SideTable};
#[cfg(debug_assertions)]
use vize_l2::{
    artifact::L2TemplateError,
    op::{Op, Region, RenderExprOp},
};

const PASS: PassDesc = PassDesc::new(
    "current-slots",
    PassKind::MandatoryLowering,
    Fusability::Barrier,
    Preserved::ALL,
);
const PIPELINE: Pipeline = Pipeline::new("s2", &[PASS]);
fn event() -> PassEvent<'static> {
    PassEvent {
        pipeline: &PIPELINE,
        group_index: 0,
        group: PIPELINE.group(0).unwrap(),
        pass_index: 0,
    }
}
fn parts<'a>(arena: &'a Allocator, object: bool) -> L2TemplateParts<'a> {
    let source = if object {
        "{ get head() { return value; } }"
    } else {
        "() => value"
    };
    let whole = Span::new(0, source.len() as u32);
    let expression = ExprRef::Js(JsExpr::parse_render_in(arena, source, whole).unwrap());
    let mut builder = Builder::new(arena, source).unwrap();
    if object {
        builder
            .slot_object_properties(expression, whole, |_, _| {})
            .unwrap();
    } else {
        builder
            .default_slot_value(expression, whole, |_, _| {})
            .unwrap();
    }
    builder.finish().unwrap().into_parts()
}
#[cfg(debug_assertions)]
fn message(action: impl FnOnce()) -> vize_l0::String {
    let payload =
        catch_unwind(AssertUnwindSafe(action)).expect_err("structural failure must panic");
    #[expect(
        clippy::disallowed_types,
        reason = "the standard runtime panic payload owns a std String"
    )]
    let text = payload
        .downcast::<std::string::String>()
        .expect("formatted panic");
    vize_l0::String::from(text.as_str())
}

#[test]
fn zero_root_live_slots_pass_without_admitting_their_lossy_raw_host_projection() {
    let arena = Allocator::default();
    for object in [false, true] {
        let parts = parts(&arena, object);
        assert_eq!(validate_current(&parts), Ok(1));
        let mut observer = VerifyObserver::new();
        observer.note(&event());
        observer.check_current(&event(), &parts);
        let raw = Page::of(&parts.root.ops);
        assert_eq!(raw.op_count(), 1);
        let violations = verify(&raw, Rigor::Canonical);
        assert_eq!(violations.len(), 1);
        assert_eq!(
            violations.first().unwrap().code,
            ViolationCode::RenderRegions
        );
        #[cfg(debug_assertions)]
        assert_eq!(
            message(|| observer.check(&event(), &raw)),
            vize_l0::cstr!(
                "L2 verifier: 1 violation(s) after `s2.current-slots`\nL2V007 @0:{} `ui.render-expr` host and maximal regions disagree",
                parts.source.len()
            )
        );
    }
}

#[cfg(debug_assertions)]
#[test]
fn changed_actual_ast_role_fails_with_typed_reason_and_the_exact_pass() {
    let arena = Allocator::default();
    let mut parts = parts(&arena, false);
    let [Op::DefaultSlotValue(host)] = parts.root.ops.as_mut_slice() else {
        panic!("retained role");
    };
    host.expression = ExprRef::Js(JsExpr::parse_in(&arena, "value", Span::new(6, 11)).unwrap());
    assert_eq!(
        validate_current(&parts),
        Err(L2TemplateError::InvalidRenderExpr {
            node: NodeId::FIRST,
            span: Span::new(0, 11)
        })
    );
    assert_eq!(
        message(|| VerifyObserver::new().check_current(&event(), &parts)),
        "L2 current verifier: structural failure after `s2.current-slots`\nInvalidRenderExpr { node: NodeId(0), span: Span { start: 0, end: 11 } }"
    );
}

#[cfg(debug_assertions)]
#[test]
fn current_checks_keep_the_first_actual_node_error() {
    let arena = Allocator::default();
    let mut parts = parts(&arena, false);
    let [Op::DefaultSlotValue(host)] = parts.root.ops.as_mut_slice() else {
        panic!("retained role");
    };
    host.span = Span::new(0, 12);
    host.expression = ExprRef::Js(JsExpr::parse_in(&arena, "value", Span::new(6, 11)).unwrap());
    assert_eq!(
        message(|| VerifyObserver::new().check_current(&event(), &parts)),
        "L2 current verifier: structural failure after `s2.current-slots`\nInvalidSpan { node: Some(NodeId(0)), span: Span { start: 0, end: 12 } }"
    );
}

#[cfg(debug_assertions)]
#[test]
fn manually_forged_zero_root_ordinary_host_stays_invalid_live_and_on_raw_wire() {
    let arena = Allocator::default();
    let source = "() => value";
    let whole = Span::new(0, 11);
    let expression = ExprRef::Js(JsExpr::parse_render_in(&arena, source, whole).unwrap());
    let parts = L2TemplateParts::new(
        source,
        Region {
            ops: vize_l0::Vec::from_iter_in(
                [Op::RenderExpr(vize_l0::Box::new_in(
                    RenderExprOp {
                        expression,
                        regions: vize_l0::Vec::new_in(&&arena),
                        span: whole,
                    },
                    &&arena,
                ))],
                &&arena,
            ),
        },
    );
    assert_eq!(
        validate_current(&parts),
        Err(L2TemplateError::InvalidRenderExpr {
            node: NodeId::FIRST,
            span: whole
        })
    );
    assert_eq!(
        message(|| VerifyObserver::new().check_current(&event(), &parts)),
        "L2 current verifier: structural failure after `s2.current-slots`\nInvalidRenderExpr { node: NodeId(0), span: Span { start: 0, end: 11 } }"
    );
    let raw = Page::of(&parts.root.ops);
    assert_eq!(
        verify(&raw, Rigor::Raw).first().unwrap().code,
        ViolationCode::RenderRegions
    );
    let vize_l2::dump::Op::RenderExpr(host) = raw.ops.first().unwrap() else {
        panic!("raw projection");
    };
    assert!(matches!(
        host.load_expression_in(&arena),
        Err(vize_l2::op::RenderExprError::Empty)
    ));
}

#[cfg(debug_assertions)]
#[test]
fn raw_side_table_checks_still_use_the_same_dense_projected_page_count() {
    let arena = Allocator::default();
    let parts = parts(&arena, false);
    let raw = Page::of(&parts.root.ops);
    let observer = VerifyObserver::new();
    observer.check_current(&event(), &parts);
    let mut table = SideTable::new();
    table.insert(NodeId::FIRST, "actual host");
    observer.check_table(&event(), &raw, &table);
    table.insert(NodeId::from_index(1).unwrap(), "missing");
    assert_eq!(
        message(|| observer.check_table(&event(), &raw, &table)),
        "L2 verifier: 1 violation(s) after `s2.current-slots`\nL2V003 @0:0 side table references %1, but the artifact numbers 1 ops"
    );
}

#[cfg(debug_assertions)]
#[test]
fn reordered_actual_lazy_regions_are_rejected_before_the_pass_continues() {
    let arena = Allocator::default();
    let source = "() => [<a/>, <b/>]";
    let whole = Span::new(0, 18);
    let expression = ExprRef::Js(JsExpr::parse_render_in(&arena, source, whole).unwrap());
    let mut builder = Builder::new(&arena, source).unwrap();
    builder
        .default_slot_value(expression, whole, |regions, _| {
            for root in ["<a/>", "<b/>"] {
                let start = source.find(root).unwrap() as u32;
                regions
                    .region(Span::new(start, start + 4), |_, _| {})
                    .unwrap();
            }
        })
        .unwrap();
    let mut parts = builder.finish().unwrap().into_parts();
    VerifyObserver::new().check_current(&event(), &parts);
    let [Op::DefaultSlotValue(host)] = parts.root.ops.as_mut_slice() else {
        panic!("actual retained role");
    };
    host.regions.reverse();
    assert_eq!(
        message(|| VerifyObserver::new().check_current(&event(), &parts)),
        "L2 current verifier: structural failure after `s2.current-slots`\nInvalidRenderExpr { node: NodeId(0), span: Span { start: 0, end: 18 } }"
    );
}

mod provenance;
