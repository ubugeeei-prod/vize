use super::*;

fn relative_world(root_specifier: &str, root_target: &str) -> ResolvedTypeWorld {
    let mut world = world(root_target);
    let root = Arc::make_mut(world.modules.get_mut("root").unwrap());
    let mut reference = root.direct_imports.remove("vue").unwrap();
    reference.specifier = root_specifier.into();
    root.direct_imports.insert(root_specifier.into(), reference);
    let owner = Arc::make_mut(world.modules.get_mut("owner").unwrap());
    owner.imports.get_mut("Reference").unwrap().target.specifier = "./group".into();
    owner.declarations.get_mut("Slots").unwrap().body = "{ empty?: () => any; group?: (p: { group: Reference<Item> }) => any } & { [K in `${keyof Item & string}-label`]?: (p: { row: { original: Item } }) => any }".into();
    world
}

#[test]
fn sibling_relative_interfaces_use_the_root_import_for_the_same_module() {
    for specifier in ["./group", "../shared/group"] {
        let (result, arities) = relative_world(specifier, "vue-entry")
            .resolve_slot_signatures_with_parameter_counts("Slots<T>", "T");
        assert!(result.complete, "{specifier}");
        assert_eq!(arities, vec![0, 1, 1]);
        assert!(
            result.signatures[1]
                .payload_type
                .contains(&format!("import(\"{specifier}\").Ref<T>"))
        );
        assert!(result.signatures[2].payload_type.contains("original: (T)"));
    }
}

#[test]
fn relative_interface_identity_is_not_inferred_from_equal_spellings() {
    for mode in [
        "different-file",
        "missing-root",
        "incomplete-root",
        "unsafe-root",
    ] {
        let mut world = relative_world("./group", "vue-entry");
        let root = Arc::make_mut(world.modules.get_mut("root").unwrap());
        match mode {
            "different-file" => {
                root.direct_imports.get_mut("./group").unwrap().module =
                    Some("different-directory/group".into())
            }
            "missing-root" => root.direct_imports.clear(),
            "incomplete-root" => root.complete = false,
            "unsafe-root" => {
                root.direct_imports.get_mut("./group").unwrap().specifier = "./bad\"group".into()
            }
            _ => unreachable!(),
        }
        let (result, arities) =
            world.resolve_slot_signatures_with_parameter_counts("Slots<T>", "T");
        assert!(!result.complete, "{mode}");
        assert!(result.signatures.is_empty(), "{mode}");
        assert!(arities.is_empty(), "{mode}");
    }
}
