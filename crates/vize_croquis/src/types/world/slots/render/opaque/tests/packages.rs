use super::*;

fn package_world(root_target: &str) -> ResolvedTypeWorld {
    let mut world = world(root_target);
    let root = Arc::make_mut(world.modules.get_mut("root").unwrap());
    let mut reference = root.direct_imports.remove("vue").unwrap();
    reference.specifier = "@tanstack/table-core".into();
    root.direct_imports
        .insert(reference.specifier.clone(), reference);
    let owner = Arc::make_mut(world.modules.get_mut("owner").unwrap());
    let binding = owner.imports.get_mut("Reference").unwrap();
    binding.target.specifier = "@tanstack/table-core".into();
    world
}

#[test]
fn external_interfaces_retain_their_export_and_substituted_arguments() {
    let (result, arities) =
        package_world("vue-entry").resolve_slot_signatures_with_parameter_counts("Slots<T>", "T");
    assert!(result.complete);
    assert_eq!(arities, vec![0, 1]);
    assert_eq!(
        result.signatures[1].payload_type,
        "(import(\"@tanstack/table-core\").Ref<T>)"
    );
}

#[test]
fn package_payloads_decline_different_root_identity_or_unsafe_module_spelling() {
    let result = package_world("different-package").resolve_slot_signatures("Slots<T>", "T");
    assert!(!result.complete);
    for specifier in [
        "./vue",
        "/vue",
        "bad\"module",
        "bad\\module",
        "node:vue",
        "",
    ] {
        let mut world = package_world("vue-entry");
        let root = Arc::make_mut(world.modules.get_mut("root").unwrap());
        let mut reference = root.direct_imports.remove("@tanstack/table-core").unwrap();
        reference.specifier = specifier.into();
        root.direct_imports.insert(specifier.into(), reference);
        let owner = Arc::make_mut(world.modules.get_mut("owner").unwrap());
        owner.imports.get_mut("Reference").unwrap().target.specifier = specifier.into();
        assert!(
            !world.resolve_slot_signatures("Slots<T>", "T").complete,
            "{specifier}"
        );
    }
}
