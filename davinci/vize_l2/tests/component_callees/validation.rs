use super::*;

#[test]
fn selector_checks_current_ir_and_rejects_missing_valueless_spread_or_computed_bindings() {
    let arena = Allocator::default();
    let source = "Chosen";
    let value = expression(&arena, source, source);
    let mut bindings = Vec::from_iter_in([binding(&arena, value)], &&arena);
    let selector = FrameworkSelection::binding(&bindings, 0).unwrap();
    assert_eq!(
        FrameworkSelection::binding(&bindings, 1),
        Err(InvalidCallee::MissingBinding)
    );
    assert_eq!(
        FrameworkSelection::attribute(&[], 0),
        Err(InvalidCallee::MissingAttribute)
    );
    let marker = BindingOp::VueOnce(Box::new_in(
        vize_l2::op::VueOnceOp { span: value.span() },
        &&arena,
    ));
    assert_eq!(
        FrameworkSelection::binding(&[marker], 0),
        Err(InvalidCallee::NotValueBinding)
    );
    for name in [None, Some(DynamicName::Dynamic(value))] {
        let BindingOp::Bind(actual) = bindings.first_mut().unwrap() else {
            panic!("bind")
        };
        actual.name = name;
        assert_eq!(
            selector.validate(&[], &bindings),
            Err(InvalidCallee::NotValueBinding)
        );
    }
    let BindingOp::Bind(actual) = bindings.first_mut().unwrap() else {
        panic!("bind")
    };
    actual.name = Some(DynamicName::Static("is"));
    actual.value = None;
    let parts = L2TemplateParts::new(
        source,
        Region {
            ops: Vec::from_iter_in(
                [component(
                    &arena,
                    ComponentCallee::FrameworkSelection(selector),
                    bindings,
                    whole(source),
                )],
                &&arena,
            ),
        },
    );
    let view = CalleeRoot::borrow(&parts)
        .root()
        .ops()
        .next()
        .unwrap()
        .component()
        .unwrap();
    assert!(matches!(
        view.binding(),
        Err(InvalidCallee::NotValueBinding)
    ));
    assert!(
        matches!(L2Template::try_new(parts), Err(rejected) if matches!(rejected.error, L2TemplateError::InvalidComponentCallee { reason: InvalidCallee::NotValueBinding, .. }))
    );
}

#[test]
fn a_failed_deferred_selector_never_publishes_a_finished_owner() {
    let arena = Allocator::default();
    let mut builder = Builder::new(&arena, "<component/>").unwrap();
    assert!(matches!(
        builder.component_framework_binding(0, Vec::new_in(&&arena), Span::new(0, 12), |_, _| {}),
        Err(L2TemplateError::InvalidComponentCallee {
            reason: InvalidCallee::MissingBinding,
            ..
        })
    ));
    assert!(
        matches!(builder.finish(), Err(rejected) if matches!(rejected.error, L2TemplateError::UnfinishedOwner { .. }))
    );
}
