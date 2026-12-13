use std::sync::Arc;
use vize_carton::FxHashMap;

use crate::types::world::{
    ResolvedTypeWorld, TypeDeclaration, TypeDeclarationKind, TypeExportBinding, TypeImport,
    TypeModule, TypeModuleReference,
};

fn reference(target: &str) -> TypeModuleReference {
    TypeModuleReference {
        specifier: "vue".into(),
        module: Some(target.into()),
    }
}

fn world(root_target: &str) -> ResolvedTypeWorld {
    let mut root = TypeModule {
        complete: true,
        ..TypeModule::default()
    };
    root.direct_imports
        .insert("vue".into(), reference(root_target));
    let mut owner = root.clone();
    owner.direct_imports.clear();
    owner.imports.insert(
        "Reference".into(),
        TypeImport {
            target: reference("vue-entry"),
            exported: Some("Ref".into()),
        },
    );
    let mut vue = TypeModule {
        complete: true,
        ..TypeModule::default()
    };
    vue.declarations.insert(
        "Ref".into(),
        TypeDeclaration {
            kind: TypeDeclarationKind::Interface,
            body: "{ value: Item; [RefSymbol]: true }".into(),
            extends: Vec::new(),
            type_parameters: Some("<Item>".into()),
            declaration_source: "export interface Ref<Item> { value: Item; [RefSymbol]: true }"
                .into(),
        },
    );
    vue.exports
        .insert("Ref".into(), TypeExportBinding::Local("Ref".into()));
    root.imports.insert(
        "Slots".into(),
        TypeImport {
            target: TypeModuleReference {
                specifier: "./slots".into(),
                module: Some("owner".into()),
            },
            exported: Some("Slots".into()),
        },
    );
    owner.declarations.insert("Slots".into(), TypeDeclaration {
        kind: TypeDeclarationKind::Alias,
        body: "{ empty?: () => any } & { [K in `${keyof Item & string}-label`]?: (p: Reference<Item>) => any }".into(),
        extends: Vec::new(), type_parameters: Some("<Item>".into()), declaration_source: "".into(),
    });
    owner
        .exports
        .insert("Slots".into(), TypeExportBinding::Local("Slots".into()));
    ResolvedTypeWorld {
        root_module: "root".into(),
        modules: FxHashMap::from_iter([
            ("root".into(), Arc::new(root)),
            ("owner".into(), Arc::new(owner)),
            ("vue-entry".into(), Arc::new(vue)),
        ]),
    }
}

#[test]
fn named_vue_interfaces_keep_export_identity_and_zero_parameter_arity() {
    let (result, counts) =
        world("vue-entry").resolve_slot_signatures_with_parameter_counts("Slots<T>", "T");
    assert_eq!(counts, vec![0, 1]);
    assert!(result.complete);
    assert!(result.has_pattern_keys);
    assert!(!result.needs_modules);
    assert_eq!(result.signatures[0].payload_type, "unknown");
    assert_eq!(
        result.signatures[1].payload_type,
        "(import(\"vue\").Ref<T>)"
    );
}

#[test]
fn vue_barrel_keeps_ref_without_following_transitive_packages() {
    let dom = "@vue/runtime-dom";
    let vapor = "@vue/runtime-vapor";
    for (root, packages, expected) in [
        ("vue-entry", &[dom][..], true),
        ("vue-entry", &[dom, vapor], true),
        ("other-vue", &[dom, vapor], false),
        ("other-vue", &[dom], false),
        ("vue-entry", &[vapor], false),
        ("vue-entry", &[dom, "unrelated"], false),
    ] {
        let mut world = world(root);
        let entry = Arc::make_mut(world.modules.get_mut("vue-entry").unwrap());
        entry.exports.clear();
        entry.declarations.clear();
        for &package in packages {
            entry.star_exports.push(TypeModuleReference {
                specifier: package.into(),
                module: None,
            });
        }
        let result = world.resolve_slot_signatures("Slots<T>", "T");
        assert_eq!(result.complete, expected, "{root} {packages:?}");
        if expected {
            assert_eq!(
                result.signatures[1].payload_type,
                "(import(\"vue\").Ref<T>)"
            );
        }
    }
}

#[test]
fn different_root_package_missing_export_and_lexical_shadows_refuse_whole_contract() {
    for mode in [
        "different-root",
        "missing-export",
        "shadow",
        "namespace",
        "incomplete",
    ] {
        let mut world = world(if mode == "different-root" {
            "other-vue"
        } else {
            "vue-entry"
        });
        match mode {
            "missing-export" => Arc::make_mut(world.modules.get_mut("vue-entry").unwrap())
                .exports
                .clear(),
            "shadow" => {
                Arc::make_mut(world.modules.get_mut("owner").unwrap())
                    .unsupported_declarations
                    .insert("Reference".into());
            }
            "namespace" => {
                Arc::make_mut(world.modules.get_mut("owner").unwrap())
                    .imports
                    .get_mut("Reference")
                    .unwrap()
                    .exported = None
            }
            "incomplete" => Arc::make_mut(world.modules.get_mut("owner").unwrap()).complete = false,
            _ => {}
        }
        let (result, counts) = world.resolve_slot_signatures_with_parameter_counts("Slots<T>", "T");
        assert!(!result.complete, "{mode}");
        assert_eq!(result.signatures, Vec::new(), "{mode}");
        assert_eq!(counts, Vec::<usize>::new(), "{mode}");
    }
}

#[test]
fn opaque_arguments_still_refuse_mapped_key_dependence_and_recursive_aliases() {
    for payload in ["Reference<Item[K]>", "Loop<Item>"] {
        let mut world = world("vue-entry");
        let owner = Arc::make_mut(world.modules.get_mut("owner").unwrap());
        owner.declarations.get_mut("Slots").unwrap().body = format!("{{ empty?: () => any }} & {{ [K in `${{keyof Item & string}}-label`]?: (p: {payload}) => any }}").into();
        owner.declarations.insert(
            "Loop".into(),
            TypeDeclaration {
                kind: TypeDeclarationKind::Alias,
                body: "Loop<Item>".into(),
                extends: Vec::new(),
                type_parameters: Some("<Item>".into()),
                declaration_source: "".into(),
            },
        );
        let (result, counts) = world.resolve_slot_signatures_with_parameter_counts("Slots<T>", "T");
        assert!(!result.complete, "{payload}");
        assert_eq!(result.signatures, Vec::new(), "{payload}");
        assert_eq!(counts, Vec::<usize>::new(), "{payload}");
    }
}

#[test]
fn opaque_slot_imports_reject_absolute_paths_and_unsafe_specifiers() {
    for specifier in ["/absolute", "pkg\"suffix", "pkg\\path"] {
        let mut world = world("vue-entry");
        let root = Arc::make_mut(world.modules.get_mut("root").unwrap());
        let mut target = root.direct_imports.remove("vue").unwrap();
        target.specifier = specifier.into();
        root.direct_imports.insert(specifier.into(), target.clone());
        let owner = Arc::make_mut(world.modules.get_mut("owner").unwrap());
        owner.imports.get_mut("Reference").unwrap().target = target;
        assert!(
            !world.resolve_slot_signatures("Slots<T>", "T").complete,
            "{specifier}"
        );
    }
}
