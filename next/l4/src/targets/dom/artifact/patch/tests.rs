use super::storage::StoredPatchAnalysis;
use super::*;

#[test]
fn binding_metadata_projects_into_lattice_classes() {
    assert_eq!(
        binding_kind_lattice_fact(BindingKind::SetupConst).proven_class(),
        Some(ReactivityClass::Static)
    );
    assert_eq!(
        binding_kind_lattice_fact(BindingKind::LiteralConst).proven_class(),
        Some(ReactivityClass::Static)
    );
    assert_eq!(
        binding_kind_lattice_fact(BindingKind::ExternalModule).proven_class(),
        Some(ReactivityClass::Static)
    );
    assert_eq!(
        binding_kind_lattice_fact(BindingKind::Props).proven_class(),
        Some(ReactivityClass::PropsStable)
    );
    assert_eq!(
        binding_kind_lattice_fact(BindingKind::PropsAliased).proven_class(),
        Some(ReactivityClass::PropsStable)
    );
    assert_eq!(
        binding_kind_lattice_fact(BindingKind::SetupRef).proven_class(),
        Some(ReactivityClass::Reactive)
    );
    assert_eq!(
        binding_kind_lattice_fact(BindingKind::Options).proven_class(),
        Some(ReactivityClass::Reactive)
    );
}

#[test]
fn handler_patch_gate_keeps_the_shipped_constant_surface() {
    assert!(handler_static_patch_binding(BindingKind::SetupConst));
    assert!(handler_static_patch_binding(BindingKind::LiteralConst));

    assert!(!handler_static_patch_binding(BindingKind::ExternalModule));
    assert!(!handler_static_patch_binding(
        BindingKind::JsGlobalUniversal
    ));
    assert!(!handler_static_patch_binding(BindingKind::Props));
    assert!(!handler_static_patch_binding(BindingKind::SetupRef));
    assert!(!handler_static_patch_binding(BindingKind::SetupLet));
}

#[test]
fn patch_facts_materialize_lattice_handler_gate() {
    let setup_const = materialized_handler_facts(BindingKind::SetupConst);
    assert_eq!(setup_const.flag, 0);
    assert!(setup_const.dynamic_props.is_empty());

    let setup_ref = materialized_handler_facts(BindingKind::SetupRef);
    assert_eq!(setup_ref.flag, 8);
    assert_eq!(setup_ref.dynamic_props, [String::from("onClick")]);
}

#[test]
fn patch_facts_table_retains_owner_keyed_entries() {
    let mut table = PatchAnalysisTable::new();
    let owner = NodeId::from_index(7).expect("test owner id exists");
    let dynamic_props = alloc::vec![String::from("id")];
    let first = PatchAnalysis {
        flag: 8,
        dynamic_props,
    };

    assert_eq!(table.materialize(None, first.clone()), first);
    assert_eq!(table.len(), 0);
    assert_eq!(table.materialize(Some(owner), first.clone()), first);
    assert_eq!(
        table.get(owner),
        Some(&StoredPatchAnalysis::from_patch(&first))
    );

    let replacement = PatchAnalysis {
        flag: 16,
        dynamic_props: StdVec::new(),
    };
    assert_eq!(
        table.materialize(Some(owner), replacement.clone()),
        replacement
    );
    assert_eq!(
        table.get(owner),
        Some(&StoredPatchAnalysis::from_patch(&replacement))
    );
    assert_eq!(table.len(), 1);
}

#[test]
fn patch_facts_table_replaces_owners_after_out_of_order_spill() {
    let mut table = PatchAnalysisTable::new();
    for index in (0..40).rev() {
        let owner = NodeId::from_index(index * 3).expect("test owner id exists");
        table.materialize(
            Some(owner),
            PatchAnalysis {
                flag: index as i32,
                dynamic_props: StdVec::new(),
            },
        );
    }
    let owner = NodeId::from_index(21).unwrap();
    let replacement = PatchAnalysis {
        flag: 8,
        dynamic_props: StdVec::from([String::from("title")]),
    };
    table.materialize(Some(owner), replacement.clone());
    assert_eq!(table.len(), 40);
    assert_eq!(
        table.get(owner),
        Some(&StoredPatchAnalysis::from_patch(&replacement))
    );
    assert!(table.get(NodeId::from_index(1).unwrap()).is_none());
    for index in (0..40).filter(|index| *index != 7) {
        let owner = NodeId::from_index(index * 3).unwrap();
        let expected = PatchAnalysis {
            flag: index as i32,
            dynamic_props: StdVec::new(),
        };
        assert_eq!(
            table.get(owner),
            Some(&StoredPatchAnalysis::from_patch(&expected))
        );
    }
}

#[test]
fn dom_emit_observes_materialized_table_for_patch_equivalence_fixtures() {
    let cases = [
        (
            "native prop",
            r#"<div :id="id"></div>"#,
            1,
            "8 /* PROPS */, [\"id\"]",
        ),
        (
            "component prop",
            r#"<Foo :class="cls" />"#,
            1,
            "8 /* PROPS */, [\"class\"]",
        ),
        (
            "native siblings",
            r#"<div :id="id"></div><span :class="cls"></span>"#,
            2,
            "2 /* CLASS */",
        ),
    ];
    for (name, source, materialized_entries, patch_site) in cases {
        let allocator = vize_shared_lib::Allocator::new();
        let observed = crate::targets::dom::artifact::budget::emit_dom_source_patch_facts_observed(
            &allocator, source,
        )
        .unwrap_or_else(|error| panic!("{name}: L2 emit refused: {error:?}"));
        assert_eq!(
            observed.materialized_entries, materialized_entries,
            "{name}: DOM emit must retain one owner-keyed table row per VNode owner"
        );
        assert!(
            observed.emit.assembled().contains(patch_site),
            "{name}: emitted patch site must stay byte-compatible through the table"
        );
    }
}

#[test]
fn lattice_inputs_keep_dense_ids_stable() {
    for (kind, id) in [
        (BindingKind::SetupLet, 0),
        (BindingKind::SetupMaybeRef, 1),
        (BindingKind::SetupRef, 2),
        (BindingKind::SetupReactiveConst, 3),
        (BindingKind::SetupConst, 4),
        (BindingKind::Props, 5),
        (BindingKind::PropsAliased, 6),
        (BindingKind::Data, 7),
        (BindingKind::Options, 8),
        (BindingKind::LiteralConst, 9),
        (BindingKind::JsGlobalUniversal, 10),
        (BindingKind::JsGlobalBrowser, 11),
        (BindingKind::JsGlobalNode, 12),
        (BindingKind::JsGlobalDeno, 13),
        (BindingKind::JsGlobalBun, 14),
        (BindingKind::VueGlobal, 15),
        (BindingKind::ExternalModule, 16),
    ] {
        assert_eq!(binding_kind_lattice_input(kind).id.index(), id);
    }
}

fn materialized_handler_facts(kind: BindingKind) -> PatchAnalysis {
    let allocator = vize_shared_lib::Allocator::new();
    let arena = &allocator;
    let handler = "handler";
    let on = BindingOp::On(vize_shared_lib::Box::new_in(
        OnOp {
            name: Some(vize_ir_l2::op::DynamicName::Static("click")),
            modifiers: vize_shared_lib::Vec::new_in(&arena),
            handler: Some(
                vize_ir_l2::expr::ExprRef::parse_js_in(
                    &allocator,
                    handler,
                    Span::new(0, handler.len() as u32),
                )
                .into(),
            ),
            span: Span::new(0, handler.len() as u32),
        },
        &arena,
    ));
    binding_patch_facts(
        &[on],
        false,
        None,
        false,
        false,
        &|_| false,
        &|_| false,
        &|on| {
            crate::targets::dom::artifact::props::handler_is_constant(handler, on, false, &|name| {
                name == handler && handler_static_patch_binding(kind)
            })
        },
        &|_| false,
        false,
    )
}
