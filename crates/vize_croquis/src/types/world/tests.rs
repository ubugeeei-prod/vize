use super::{
    ResolvedTypeWorld, TypeDeclaration, TypeDeclarationKind, TypeExportBinding, TypeImport,
    TypeLookup, TypeModule, TypeModuleReference, UnknownTypeReason,
};
use std::sync::Arc;
use vize_carton::{CompactString, FxHashMap};

fn target(module: &str) -> TypeModuleReference {
    TypeModuleReference {
        specifier: CompactString::new(module),
        module: Some(CompactString::new(module)),
    }
}

fn declaration(module: &mut TypeModule, name: &str, body: &str) {
    module.declarations.insert(
        CompactString::new(name),
        TypeDeclaration {
            kind: TypeDeclarationKind::Alias,
            body: CompactString::new(body),
            extends: Vec::new(),
            type_parameters: None,
            declaration_source: CompactString::new(body),
        },
    );
    module.exports.insert(
        CompactString::new(name),
        TypeExportBinding::Local(CompactString::new(name)),
    );
}

fn module() -> TypeModule {
    TypeModule {
        complete: true,
        ..TypeModule::default()
    }
}

fn world() -> ResolvedTypeWorld {
    let mut root = module();
    root.imports.insert(
        CompactString::new("Public"),
        TypeImport {
            target: target("barrel"),
            exported: Some(CompactString::new("Exported")),
        },
    );
    root.imports.insert(
        CompactString::new("Api"),
        TypeImport {
            target: target("barrel"),
            exported: None,
        },
    );
    let mut barrel = module();
    barrel.exports.insert(
        CompactString::new("Exported"),
        TypeExportBinding::Forward {
            target: target("api"),
            exported: CompactString::new("PrivateName"),
        },
    );
    let mut api = module();
    declaration(&mut api, "PrivateName", "{ value: string }");
    let mut unrelated = module();
    declaration(&mut unrelated, "Public", "{ wrong: number }");
    ResolvedTypeWorld {
        root_module: CompactString::new("root"),
        modules: FxHashMap::from_iter([
            (CompactString::new("root"), Arc::new(root)),
            (CompactString::new("barrel"), Arc::new(barrel)),
            (CompactString::new("api"), Arc::new(api)),
            (CompactString::new("unrelated"), Arc::new(unrelated)),
        ]),
    }
}

#[test]
fn aliases_and_namespace_members_keep_declaration_identity() {
    let world = world();
    let TypeLookup::Found(id) = world.resolve("root", "Public") else {
        panic!("public import should resolve")
    };
    assert_eq!(id.module, "api");
    assert_eq!(id.name, "PrivateName");
    assert_eq!(
        world.resolve("root", "Api.Exported"),
        TypeLookup::Found(id.clone())
    );
    assert_eq!(world.declaration(&id).unwrap().body, "{ value: string }");
    assert!(matches!(
        world.resolve("api", "Public"),
        TypeLookup::Unknown(_)
    ));
}

#[test]
fn public_world_literals_share_native_rows_and_observe_later_facade_mutation() {
    let mut row: vize_l2::analysis::type_world::TypeModule = module();
    declaration(&mut row, "Public", "{ value: string }");
    let shared = Arc::new(row);
    let retained = Arc::clone(&shared);
    let mut world = ResolvedTypeWorld {
        root_module: CompactString::new("root"),
        modules: FxHashMap::from_iter([(CompactString::new("root"), shared)]),
    };
    let public_row: &TypeModule = world.modules["root"].as_ref();
    assert!(core::ptr::eq(public_row, retained.as_ref()));
    let native_lookup: vize_l2::analysis::type_world::TypeLookup = world.resolve("root", "Public");
    assert_eq!(
        native_lookup,
        TypeLookup::Found(super::TypeDeclarationId {
            module: CompactString::new("root"),
            name: CompactString::new("Public"),
        })
    );
    Arc::make_mut(world.modules.get_mut("root").unwrap())
        .declarations
        .remove("Public");
    let TypeLookup::Unknown(unknown) = world.resolve("root", "Public") else {
        panic!("mutable facade cannot silently reuse an earlier lookup");
    };
    assert_eq!(unknown.module, "root");
    assert_eq!(unknown.name, "Public");
    assert_eq!(unknown.reason, UnknownTypeReason::Unbound);
    assert_eq!(retained.declarations["Public"].body, "{ value: string }");
}

#[test]
fn missing_star_does_not_prove_a_unique_export() {
    for reverse in [false, true] {
        let mut world = world();
        let mut stars = vec![target("api"), target("missing")];
        if reverse {
            stars.reverse();
        }
        Arc::make_mut(world.modules.get_mut("barrel").unwrap()).star_exports = stars;
        let TypeLookup::Unknown(reference) = world.resolve("root", "Api.PrivateName") else {
            panic!("missing star may contain an ambiguous export")
        };
        assert_eq!(reference.reason, UnknownTypeReason::MissingModule);
    }
}

#[test]
fn duplicate_stars_accept_the_same_identity_and_reject_distinct_declarations() {
    let mut world = world();
    Arc::make_mut(world.modules.get_mut("barrel").unwrap()).star_exports =
        vec![target("api"), target("api")];
    assert!(matches!(
        world.resolve("root", "Api.PrivateName"),
        TypeLookup::Found(_)
    ));
    let mut duplicate = module();
    declaration(&mut duplicate, "PrivateName", "number");
    world
        .modules
        .insert(CompactString::new("duplicate"), Arc::new(duplicate));
    Arc::make_mut(world.modules.get_mut("barrel").unwrap())
        .star_exports
        .push(target("duplicate"));
    let TypeLookup::Unknown(reference) = world.resolve("root", "Api.PrivateName") else {
        panic!("distinct declarations are ambiguous")
    };
    assert_eq!(reference.reason, UnknownTypeReason::AmbiguousExport);
}

#[test]
fn reexport_cycles_are_bounded_and_explicit() {
    let mut world = world();
    Arc::make_mut(world.modules.get_mut("barrel").unwrap())
        .exports
        .insert(
            CompactString::new("Loop"),
            TypeExportBinding::Forward {
                target: target("barrel"),
                exported: CompactString::new("Loop"),
            },
        );
    let TypeLookup::Unknown(reference) = world.resolve("root", "Api.Loop") else {
        panic!("cycle cannot resolve")
    };
    assert_eq!(reference.reason, UnknownTypeReason::ResolutionCycle);
}

#[test]
fn imported_call_signatures_resolve_event_names() {
    let mut world = world();
    let api = Arc::make_mut(world.modules.get_mut("api").unwrap());
    api.declarations.insert(
        CompactString::new("CallSignatureEmits"),
        TypeDeclaration {
            kind: TypeDeclarationKind::Interface,
            body: CompactString::new(
                "{ (e: 'navigate', value: string): void; (e: 'close'): void }",
            ),
            extends: Vec::new(),
            type_parameters: None,
            declaration_source: CompactString::new("interface CallSignatureEmits {}"),
        },
    );
    api.exports.insert(
        CompactString::new("CallSignatureEmits"),
        TypeExportBinding::Local(CompactString::new("CallSignatureEmits")),
    );
    api.declarations.insert(
        CompactString::new("PartialCallSignatureEmits"),
        TypeDeclaration {
            kind: TypeDeclarationKind::Alias,
            body: CompactString::new("((event: 'open') => void) | ((event: string) => void)"),
            extends: Vec::new(),
            type_parameters: None,
            declaration_source: CompactString::new("type PartialCallSignatureEmits = never"),
        },
    );
    api.exports.insert(
        CompactString::new("PartialCallSignatureEmits"),
        TypeExportBinding::Local(CompactString::new("PartialCallSignatureEmits")),
    );
    let root = Arc::make_mut(world.modules.get_mut("root").unwrap());
    root.imports.insert(
        CompactString::new("CallSignatureEmits"),
        TypeImport {
            target: target("api"),
            exported: Some(CompactString::new("CallSignatureEmits")),
        },
    );
    root.imports.insert(
        CompactString::new("PartialCallSignatureEmits"),
        TypeImport {
            target: target("api"),
            exported: Some(CompactString::new("PartialCallSignatureEmits")),
        },
    );
    let resolved = world.resolve_events("CallSignatureEmits");
    assert!(resolved.complete);
    assert_eq!(resolved.events, ["navigate", "close"]);

    let partial = world.resolve_events("PartialCallSignatureEmits");
    assert!(!partial.complete);
    assert_eq!(partial.events, ["open"]);
}

#[test]
fn accessor_members_are_not_props() {
    let mut root = module();
    declaration(
        &mut root,
        "TestPropType",
        "{ get name(): string; set name(value: string); age?: number; footer(props: { count: number }): unknown }",
    );
    let world = ResolvedTypeWorld {
        root_module: CompactString::new("root"),
        modules: FxHashMap::from_iter([(CompactString::new("root"), Arc::new(root))]),
    };
    let resolved = world.resolve_properties("TestPropType");
    assert!(resolved.complete);
    assert_eq!(
        resolved
            .properties
            .iter()
            .map(|prop| (prop.name.as_str(), prop.optional))
            .collect::<Vec<_>>(),
        [("age", true), ("footer", false)]
    );

    let mut getter_only = module();
    declaration(&mut getter_only, "GetterOnly", "{ get name(): void }");
    let world = ResolvedTypeWorld {
        root_module: CompactString::new("root"),
        modules: FxHashMap::from_iter([(CompactString::new("root"), Arc::new(getter_only))]),
    };
    let resolved = world.resolve_properties("GetterOnly");
    assert!(resolved.complete);
    assert!(resolved.properties.is_empty());
}
