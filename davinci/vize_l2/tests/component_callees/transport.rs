use super::*;

#[test]
fn historical_projection_preserves_synthetic_is_position_and_exact_role_free_bytes() {
    let arena = Allocator::default();
    let source = "Chosen Prop";
    let target = expression(&arena, source, "Chosen");
    let prop = expression(&arena, source, "Prop");
    let direct_ops = [component(
        &arena,
        direct(&arena, target),
        Vec::from_iter_in([binding(&arena, prop)], &&arena),
        whole(source),
    )];
    let old_ops = [component(
        &arena,
        ComponentCallee::Asset("component"),
        Vec::from_iter_in([binding(&arena, target), binding(&arena, prop)], &&arena),
        whole(source),
    )];
    let projected = Page::of(&direct_ops);
    let old = Page::of(&old_ops);
    assert_eq!(projected, old);
    assert_eq!(
        projected.print_to_string(Mode::Full),
        old.print_to_string(Mode::Full)
    );
    assert_eq!(projected.op_count(), 3);
    assert_eq!(
        Page::parse(projected.print_to_string(Mode::Full).as_str()).unwrap(),
        old
    );
    assert_eq!(ArtifactKey::of(&projected, 0), ArtifactKey::of(&old, 0));
    assert_ne!(
        ArtifactKey::of(&SemanticPage::of(&direct_ops), 0),
        ArtifactKey::of(&SemanticPage::of(&old_ops), 0)
    );
}

#[test]
fn semantic_keys_distinguish_exact_selector_slots_even_when_all_payloads_are_equal() {
    let arena = Allocator::default();
    let source = "Chosen";
    let value = expression(&arena, source, source);
    let make = |index| {
        let bindings = Vec::from_iter_in([binding(&arena, value), binding(&arena, value)], &&arena);
        let selector = FrameworkSelection::binding(&bindings, index).unwrap();
        [component(
            &arena,
            ComponentCallee::FrameworkSelection(selector),
            bindings,
            whole(source),
        )]
    };
    let first = SemanticPage::of(&make(0));
    let second = SemanticPage::of(&make(1));
    assert_eq!(first.transport(), second.transport());
    assert_ne!(ArtifactKey::of(&first, 0), ArtifactKey::of(&second, 0));
    let joined = SemanticPage::assemble([&first, &second]);
    assert_eq!(joined.transport().op_count(), 6);
    assert_ne!(
        ArtifactKey::of(&joined, 0),
        ArtifactKey::of(&SemanticPage::assemble([&second, &first]), 0)
    );
}

#[test]
fn semantic_keys_rebase_direct_spans_and_retain_roles_in_every_lazy_region() {
    let arena = Allocator::default();
    let source = "ok ? <A/> : <B/>";
    let host = JsExpr::parse_render_in(&arena, source, whole(source)).unwrap();
    let make = |direct_second: bool| {
        let regions = Vec::from_iter_in(
            [("<A/>", "A", false), ("<B/>", "B", direct_second)]
                .into_iter()
                .map(|(jsx, name, is_direct)| {
                    let value = expression(&arena, source, name);
                    let (callee, bindings) = if is_direct {
                        (direct(&arena, value), Vec::new_in(&&arena))
                    } else {
                        (
                            ComponentCallee::Asset("component"),
                            Vec::from_iter_in([binding(&arena, value)], &&arena),
                        )
                    };
                    RenderExprRegion {
                        span: at(source, jsx),
                        region: Region {
                            ops: Vec::from_iter_in(
                                [component(&arena, callee, bindings, at(source, jsx))],
                                &&arena,
                            ),
                        },
                    }
                }),
            &&arena,
        );
        [Op::RenderExpr(Box::new_in(
            RenderExprOp {
                expression: ExprRef::Js(host),
                regions,
                span: whole(source),
            },
            &&arena,
        ))]
    };
    let old = SemanticPage::of(&make(false));
    let explicit = SemanticPage::of(&make(true));
    assert_eq!(old.transport(), explicit.transport());
    assert_ne!(ArtifactKey::of(&old, 0), ArtifactKey::of(&explicit, 0));
    let shifted = ExprRef::Js(JsExpr::parse_in(&arena, "A", Span::new(101, 102)).unwrap());
    let original = ExprRef::Js(JsExpr::parse_in(&arena, "A", Span::new(1, 2)).unwrap());
    let a = SemanticPage::of(&[component(
        &arena,
        direct(&arena, original),
        Vec::new_in(&&arena),
        Span::new(0, 4),
    )]);
    let b = SemanticPage::of(&[component(
        &arena,
        direct(&arena, shifted),
        Vec::new_in(&&arena),
        Span::new(100, 104),
    )]);
    assert_eq!(ArtifactKey::of(&a, 0), ArtifactKey::of(&b, 100));
}
