use super::*;

#[test]
fn direct_attachment_identity_does_not_collapse_shared_expression_targets() {
    let arena = Allocator::default();
    let value = expression(&arena, "Chosen", "Chosen");
    let parts = L2TemplateParts::new(
        "Chosen",
        Region {
            ops: Vec::from_iter_in(
                [
                    component(
                        &arena,
                        direct(&arena, value),
                        Vec::new_in(&&arena),
                        value.span(),
                    ),
                    component(
                        &arena,
                        direct(&arena, value),
                        Vec::new_in(&&arena),
                        value.span(),
                    ),
                ],
                &&arena,
            ),
        },
    );
    let mut views = CalleeRoot::borrow(&parts).root().ops();
    let first = views.next().unwrap().component().unwrap();
    let second = views.next().unwrap().component().unwrap();
    assert!(!first.same_owner(second));
    assert!(!core::ptr::eq(
        first.direct_value().unwrap(),
        second.direct_value().unwrap()
    ));
    assert_eq!(
        first.direct_value().unwrap().expression.span(),
        second.direct_value().unwrap().expression.span()
    );
}
