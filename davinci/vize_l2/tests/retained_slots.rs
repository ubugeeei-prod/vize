//! Retained function values and object property sequences are explicit roles.

use vize_l0::{
    Allocator, Span, Vec,
    dump::{Dump, Mode},
    key::ArtifactKey,
};
use vize_l2::{
    artifact::{Builder, L2Template, validate_current},
    dump::{Page, SemanticPage},
    expr::{ExprRef, JsExpr},
    op::{Namespace, Op, RenderExprError, render_expr::object_properties},
};

fn whole(source: &str) -> Span {
    Span::new(0, source.len() as u32)
}

#[test]
fn ordinary_render_and_probe_hosts_still_require_a_jsx_replacement() {
    let arena = Allocator::default();
    let source = "() => value";
    let expression = ExprRef::Js(JsExpr::parse_render_in(&arena, source, whole(source)).unwrap());
    for probe in [false, true] {
        let mut builder = Builder::new(&arena, source).unwrap();
        let result = if probe {
            builder.render_slot_probe_once(expression, whole(source), |_, _| {})
        } else {
            builder
                .region()
                .render_expr(expression, whole(source), |_, _| {})
        };
        assert!(matches!(
            result,
            Err(vize_l2::artifact::L2TemplateError::InvalidRenderExpr { .. })
        ));
        assert!(builder.finish().is_err());
    }
}
fn at(source: &str, text: &str) -> Span {
    let start = source.find(text).unwrap() as u32;
    Span::new(start, start + text.len() as u32)
}

#[test]
fn zero_jsx_functions_and_objects_validate_live_without_weakening_raw_hosts() {
    let arena = Allocator::default();
    for (source, object) in [
        (
            "function named({x}, ...rest) { tap(arguments, this, new.target, named, rest); return x; }",
            false,
        ),
        (
            "{ get named() { effect(); return compute(); }, [key()]: next, ...spread }",
            true,
        ),
    ] {
        let js = JsExpr::parse_render_in(&arena, source, whole(source)).unwrap();
        let expression = ExprRef::Js(js);
        let mut builder = Builder::new(&arena, source).unwrap();
        if object {
            builder
                .slot_object_properties(expression, whole(source), |_, _| {})
                .unwrap();
        } else {
            builder
                .default_slot_value(expression, whole(source), |_, _| {})
                .unwrap();
        }
        let tree = builder.finish().unwrap();
        assert_eq!(validate_current(tree.parts()).unwrap(), 1);
        assert_eq!(tree.node_count(), 1);
        let host = match tree.root().ops.first().unwrap() {
            Op::DefaultSlotValue(host) if !object => host,
            Op::SlotObjectProperties(host) if object => host,
            _ => panic!("declared retained role"),
        };
        assert!(host.regions.is_empty());
        let ExprRef::Js(retained) = host.expression else {
            panic!("original Js")
        };
        assert!(core::ptr::eq(retained.ast, js.ast));
        let raw = Page::of(&tree.root().ops);
        let bytes = raw.print_to_string(Mode::Full);
        assert_eq!(Page::parse(bytes.as_str()).unwrap(), raw);
        let vize_l2::dump::Op::RenderExpr(raw_host) = raw.ops.first().unwrap() else {
            panic!("raw host")
        };
        assert_eq!(
            raw_host.load_expression_in(&arena).unwrap_err(),
            RenderExprError::Empty
        );
        assert_eq!(
            L2Template::try_new(tree.into_parts()).unwrap().node_count(),
            1
        );
    }
}

#[test]
fn object_property_bounds_are_authored_brace_interior_through_parentheses() {
    let arena = Allocator::default();
    let source = "({ /*lead*/ get named() { return value; }, [key()]: next, ...spread /*tail*/ })";
    let start = 100;
    let js = JsExpr::parse_render_in(
        &arena,
        source,
        Span::new(start, start + source.len() as u32),
    )
    .unwrap();
    let body = object_properties(ExprRef::Js(js)).unwrap();
    let expected_start = start + source.find('{').unwrap() as u32 + 1;
    let expected_end = start + source.rfind('}').unwrap() as u32;
    assert_eq!(body, Span::new(expected_start, expected_end));
    assert_eq!(
        source
            .get((body.start - start) as usize..(body.end - start) as usize)
            .unwrap(),
        " /*lead*/ get named() { return value; }, [key()]: next, ...spread /*tail*/ "
    );
    let value = JsExpr::parse_in(&arena, "value", Span::new(0, 5)).unwrap();
    assert_eq!(
        object_properties(ExprRef::Js(value)),
        Err(RenderExprError::Expression)
    );
}

#[test]
fn declared_slot_roles_require_their_actual_original_root_shape() {
    let arena = Allocator::default();
    for (source, object) in [
        ("value", false),
        ("value", true),
        ("() => value", true),
        ("{ value }", false),
    ] {
        let expression =
            ExprRef::Js(JsExpr::parse_render_in(&arena, source, whole(source)).unwrap());
        let mut builder = Builder::new(&arena, source).unwrap();
        let result = if object {
            builder.slot_object_properties(expression, whole(source), |_, _| {})
        } else {
            builder.default_slot_value(expression, whole(source), |_, _| {})
        };
        assert!(result.is_err());
        assert!(builder.finish().is_err());
    }
}

#[test]
fn retained_roles_and_generic_hosts_share_raw_bytes_but_distinct_semantic_keys() {
    let arena = Allocator::default();
    for (source, object) in [
        ("(p) => <a/>", false),
        ("{ get value() { return <a/>; }, ...rest }", true),
    ] {
        let expression =
            ExprRef::Js(JsExpr::parse_render_in(&arena, source, whole(source)).unwrap());
        let region = at(source, "<a/>");
        let make = |retained| {
            let mut builder = Builder::new(&arena, source).unwrap();
            let regions = |regions: &mut vize_l2::artifact::RenderExprBuilder<'_, '_>, _| {
                regions
                    .region(region, |children, _| {
                        children
                            .element(
                                "a",
                                Namespace::Html,
                                Vec::new_in(&&arena),
                                region,
                                |_, _| {},
                            )
                            .unwrap();
                    })
                    .unwrap();
            };
            if retained && object {
                builder
                    .slot_object_properties(expression, whole(source), regions)
                    .unwrap();
            } else if retained {
                builder
                    .default_slot_value(expression, whole(source), regions)
                    .unwrap();
            } else {
                builder
                    .region()
                    .render_expr(expression, whole(source), regions)
                    .unwrap();
            }
            builder.finish().unwrap()
        };
        let ordinary = make(false);
        let retained = make(true);
        assert_eq!(retained.node_count(), 2);
        assert_eq!(validate_current(retained.parts()).unwrap(), 2);
        let a = SemanticPage::of(&ordinary.root().ops);
        let b = SemanticPage::of(&retained.root().ops);
        assert_eq!(a.transport(), b.transport());
        assert_ne!(ArtifactKey::of(&a, 0), ArtifactKey::of(&b, 0));
        let moved = b.shifted(0, 40).unwrap();
        assert_eq!(ArtifactKey::of(&b, 0), ArtifactKey::of(&moved, 40));
        let joined = SemanticPage::assemble([&a, &b]);
        let reversed = SemanticPage::assemble([&b, &a]);
        assert_eq!(joined.transport(), reversed.transport());
        assert_ne!(ArtifactKey::of(&joined, 0), ArtifactKey::of(&reversed, 0));
        let facts = vize_l2::analysis::static_facts::run(
            retained.root(),
            retained.node_count(),
            &mut vize_l2::provenance::NoProvenance,
        );
        let child = facts
            .get(vize_l0::id::NodeId::from_index(1).unwrap())
            .unwrap();
        assert_eq!(
            child.level,
            vize_l2::analysis::static_facts::StaticLevel::NotStatic
        );
        assert!(!child.props_hoistable);
    }
}
