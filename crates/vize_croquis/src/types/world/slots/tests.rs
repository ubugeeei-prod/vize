use super::super::{
    TypeDeclaration, TypeDeclarationKind, TypeExportBinding, TypeImport, TypeModule,
    TypeModuleReference,
};
use super::{ResolvedTypeWorld, ScopedSlotSignature, ScopedSlotSignatures};
use std::sync::Arc;
use vize_carton::{CompactString, FxHashMap};

#[test]
fn parameterless_members_keep_complete_disjoint_slot_resolution_and_original_arities() {
    let world = ResolvedTypeWorld::default();
    let (resolved, counts) = world.resolve_slot_signatures_with_parameter_counts(
        "{ empty?: () => any; ready?(): any } & { [K in `cell-${string}`]?: (p: { row: T }) => any }",
        "T",
    );
    assert_eq!(counts, vec![0, 0, 1]);
    assert_eq!(
        resolved,
        ScopedSlotSignatures {
            complete: true,
            has_pattern_keys: true,
            needs_modules: false,
            signatures: vec![
                ScopedSlotSignature {
                    key_type: "\"empty\"".into(),
                    payload_type: "unknown".into(),
                    method: false,
                },
                ScopedSlotSignature {
                    key_type: "\"ready\"".into(),
                    payload_type: "unknown".into(),
                    method: true,
                },
                ScopedSlotSignature {
                    key_type: "`cell-${(string)}`".into(),
                    payload_type: "{ row: (T) }".into(),
                    method: false,
                },
            ],
        }
    );
}

#[test]
fn parameterless_patterns_preserve_the_same_bounds_and_whole_contract_fallback() {
    let world = ResolvedTypeWorld::default();
    let (resolved, counts) = world.resolve_slot_signatures_with_parameter_counts(
        "{ [K in `${string}-empty`]?: () => any } & { [K in `${string}-row`]?: (p: T) => any }",
        "T",
    );
    assert!(resolved.complete && resolved.has_pattern_keys);
    assert_eq!(counts, vec![0, 1]);
    assert_eq!(resolved.signatures[0].payload_type, "unknown");
    for contract in [
        "{ empty?: () => any } & { [K in string]: (p: T) => any }",
        "{ empty?: () => any } & { [K in `${string}-row`]: (p?: T) => any }",
        "{ empty?: () => any } & { [K in `${string}-row`]: (p: T, extra: number) => any }",
        "{ empty?: () => any } & { [K in `${string}-row`]: (...p: T[]) => any }",
        "{ empty?: () => any } & { [K in `${string}-row`]: <U>(p: U) => any }",
    ] {
        let (resolved, counts) = world.resolve_slot_signatures_with_parameter_counts(contract, "T");
        assert!(
            !resolved.complete && resolved.signatures.is_empty(),
            "{contract}"
        );
        assert!(counts.is_empty(), "{contract}");
        assert_eq!(world.resolve_slot_signatures(contract, "T"), resolved);
    }
}

fn module(aliases: &[(&str, Option<&str>, &str)]) -> TypeModule {
    let mut module = TypeModule {
        complete: true,
        ..TypeModule::default()
    };
    for (name, parameters, body) in aliases {
        module.declarations.insert(
            (*name).into(),
            TypeDeclaration {
                kind: TypeDeclarationKind::Alias,
                body: (*body).into(),
                extends: Vec::new(),
                type_parameters: parameters.map(CompactString::new),
                declaration_source: (*body).into(),
            },
        );
        module
            .exports
            .insert((*name).into(), TypeExportBinding::Local((*name).into()));
    }
    module
}

fn world(root: TypeModule) -> ResolvedTypeWorld {
    ResolvedTypeWorld {
        root_module: "root".into(),
        modules: FxHashMap::from_iter([("root".into(), Arc::new(root))]),
    }
}

#[test]
fn imported_slots_expand_in_their_own_module_and_keep_root_parameters() {
    let mut root = module(&[("Payload", Some("<U>"), "{ wrong: U }")]);
    root.imports.insert(
        "Slots".into(),
        TypeImport {
            target: TypeModuleReference {
                specifier: "./slots".into(),
                module: Some("slots".into()),
            },
            exported: Some("Slots".into()),
        },
    );
    let mut world = world(root);
    world.modules.insert("slots".into(), Arc::new(module(&[
        ("Keys", Some("<Item>"), "keyof Item & string"),
        ("Cells", Some("<Item>"), "`${Keys<Item>}-cell`"),
        ("Headers", Some("<Item>"), "`${Keys<Item>}-header`"),
        ("Payload", Some("<Item>"), "{ row: Item }"),
        ("Slots", Some("<Item>"), "{ 'group-label': (p: { group: string }) => unknown } & { [K in Cells<Item>]?: (p: Payload<Item>) => unknown } & { [K in Headers<Item>]?: (p: { column: string }) => unknown }"),
    ])));
    let result = world.resolve_slot_signatures("Slots<T>", "T extends { name: string }");
    assert_eq!(
        result,
        super::ScopedSlotSignatures {
            complete: true,
            has_pattern_keys: true,
            needs_modules: false,
            signatures: vec![
                super::ScopedSlotSignature {
                    key_type: "\"group-label\"".into(),
                    payload_type: "{ group: (string) }".into(),
                    method: false,
                },
                super::ScopedSlotSignature {
                    key_type: "(`${(((keyof (T)) & (string)))}-cell`)".into(),
                    payload_type: "({ row: (T) })".into(),
                    method: false,
                },
                super::ScopedSlotSignature {
                    key_type: "(`${(((keyof (T)) & (string)))}-header`)".into(),
                    payload_type: "{ column: (string) }".into(),
                    method: false,
                },
            ],
        }
    );
}

#[test]
fn ambiguous_or_incomplete_contracts_keep_the_entire_original_map() {
    for contract in [
        "{ fixed: (p: { n: T }) => unknown } & { [K in string]: (p: { row: T }) => unknown }",
        "{ [K in `cell-${string}`]: (p: T) => unknown } & { [K in `${string}-cell`]: (p: T) => unknown }",
        "{ [K in `${string}-cell`]: (p: T) => unknown } & { 'x-cell': (p: string) => unknown }",
        "{ same: (p: T) => unknown } & { same: (p: number) => unknown }",
        "{ [K in `${string}-cell`]: (p: { key: K; row: T }) => unknown }",
        "{ [K in `${string}-cell`]: <U>(p: U) => unknown }",
        "{ [K in `${string}-${string}`]: (p: T) => unknown }",
        "{ [K in `${string}-cell`]: (p?: T) => unknown }",
        "{ [K in `${string}-cell`]: (p: readonly T[]) => unknown }",
        "{ [K in `${string}-cell`]: (p: T, extra: string) => unknown }",
        "{ [K in keyof T as `cell-${string}`]: (p: { row: T }) => unknown }",
        "{ [K in keyof T as `cell-${K & string}`]: (p: { row: T }) => unknown }",
        "{ fixed: (p: T) => unknown } | { other: (p: T) => unknown }",
        "{ [K in keyof T as `cell-${string}` | `${K & string}`]: (p: T) => unknown }",
        "{ [K in 'a' | 'a-x' as `cell-${K & `${K}-x`}`]: (p: { row: T }) => unknown }",
        "{ [K in 'a' | 'a-x' as `cell-${(K & string) & `${K}-x`}`]: (p: { row: T }) => unknown }",
    ] {
        let result = world(module(&[])).resolve_slot_signatures(contract, "T");
        assert!(
            !result.complete && result.signatures.is_empty() && !result.needs_modules,
            "{contract}: {result:?}"
        );
    }
}

#[test]
fn cycles_and_unbound_types_settle_without_requesting_import_traversal() {
    let world = world(module(&[("Loop", Some("<U>"), "Loop<U>")]));
    for contract in ["Loop<T>", "Unknown<T>", "T extends string ? {} : never"] {
        let result = world.resolve_slot_signatures(contract, "T");
        assert!(!result.complete && !result.needs_modules, "{result:?}");
    }
}

#[test]
fn only_missing_dependency_modules_request_a_larger_world() {
    let mut root = module(&[]);
    root.imports.insert(
        "Slots".into(),
        TypeImport {
            target: TypeModuleReference {
                specifier: "./slots".into(),
                module: Some("slots".into()),
            },
            exported: Some("Slots".into()),
        },
    );
    let result = world(root).resolve_slot_signatures("Slots<T>", "T");
    assert!(!result.complete && result.needs_modules, "{result:?}");
}

#[test]
fn literal_names_prove_disjointness_using_decoded_strings() {
    let world = world(module(&[]));
    let result = world.resolve_slot_signatures("{ 'group\\x2dlabel': (p: { group: string }) => unknown } & { [K in `${keyof T & string}-cell`]: (p: { row: T }) => unknown }", "T extends object");
    assert!(result.complete, "{result:?}");
    assert_eq!(result.signatures[0].key_type, "\"group-label\"");
}

#[test]
fn an_oversized_alias_discards_the_whole_partly_expanded_contract() {
    let body = format!("{{ value: '{}' }}", "x".repeat(64 * 1024));
    let world = world(module(&[("Large", None, &body)]));
    assert_eq!(
        world.resolve_slot_signatures("{ fixed: (p: { id: T }) => unknown } & { [K in `${keyof T & string}-cell`]: (p: Large) => unknown }", "T extends object"),
        super::ScopedSlotSignatures::default(),
    );
}

#[test]
fn method_and_function_members_keep_distinct_annotation_variance() {
    let world = world(module(&[]));
    assert_eq!(world.resolve_slot_signatures("{ method(p: { row: T }): unknown; function: (p: { row: T }) => unknown } & { [K in `${keyof T & string}-cell`]: (p: { row: T }) => unknown }", "T extends object"), super::ScopedSlotSignatures {
        complete: true, has_pattern_keys: true, needs_modules: false,
        signatures: vec![
            super::ScopedSlotSignature { key_type: "\"method\"".into(), payload_type: "{ row: (T) }".into(), method: true },
            super::ScopedSlotSignature { key_type: "\"function\"".into(), payload_type: "{ row: (T) }".into(), method: false },
            super::ScopedSlotSignature { key_type: "`${((keyof (T)) & (string))}-cell`".into(), payload_type: "{ row: (T) }".into(), method: false },
        ],
    });
}

#[test]
fn repeated_alias_text_exhausts_the_copy_budget() {
    let mut aliases = vec![(
        CompactString::new("A0"),
        CompactString::new("{ a: X; b: X }"),
    )];
    for index in 1..12 {
        aliases.push((
            vize_carton::cstr!("A{index}"),
            vize_carton::cstr!("A{}<{{ a: X; b: X }}>", index - 1),
        ));
    }
    let declarations: Vec<_> = aliases
        .iter()
        .map(|(name, body)| (name.as_str(), Some("<X>"), body.as_str()))
        .collect();
    let world = world(module(&declarations));
    let shallow =
        world.resolve_slot_signatures("{ [K in `${string}-cell`]: (p: A3<T>) => unknown }", "T");
    assert!(shallow.complete, "{shallow:?}");
    let result =
        world.resolve_slot_signatures("{ [K in `${string}-cell`]: (p: A11<T>) => unknown }", "T");
    assert!(
        !result.complete && result.signatures.is_empty(),
        "{result:?}"
    );
}

#[test]
fn mapped_payload_retains_named_package_import_and_generic_argument() {
    let mut root = module(&[]);
    root.imports.insert(
        "Boxed".into(),
        TypeImport {
            target: TypeModuleReference {
                specifier: "vue".into(),
                module: None,
            },
            exported: Some("Ref".into()),
        },
    );
    let world = world(root);
    let contract = "{ [K in `${keyof T & string}-label`]?: (p: Boxed<T>) => void }";
    let slots = world.resolve_slot_signatures(contract, "T");
    assert!(slots.complete && slots.has_pattern_keys);
    assert_eq!(
        slots.signatures[0].payload_type.as_str(),
        "import('vue').Ref<T>"
    );
    assert!(
        !world
            .resolve_slot_signatures(&contract.replace("Boxed<T>", "Boxed<K>"), "T")
            .complete
    );
}

#[test]
fn package_keys_expand_and_nested_payloads_keep_the_declaring_dependency() {
    let mut root = module(&[]);
    let named = |specifier: &str, target: &str, name: &str| TypeImport {
        target: TypeModuleReference {
            specifier: specifier.into(),
            module: Some(target.into()),
        },
        exported: Some(name.into()),
    };
    root.imports
        .insert("Cells".into(), named("keys", "keys", "Cells"));
    root.imports
        .insert("Slots".into(), named("lib", "lib", "Slots"));
    root.imports.insert(
        "Payload".into(),
        named("payload-types", "app-version", "Payload"),
    );
    let mut lib = module(&[(
        "Slots",
        Some("<X>"),
        "{ [K in `${string}-cell`]: (p: Data<X>) => void }",
    )]);
    lib.imports.insert(
        "Data".into(),
        named("payload-types", "lib-version", "Payload"),
    );
    let mut world = world(root);
    world.modules.insert("lib".into(), Arc::new(lib));
    world.modules.insert(
        "lib-version".into(),
        Arc::new(module(&[("Payload", Some("<X>"), "{ row: X }")])),
    );
    world.modules.insert(
        "keys".into(),
        Arc::new(module(&[(
            "Cells",
            Some("<X>"),
            "`${keyof X & string}-cell`",
        )])),
    );
    let keyed = world.resolve_slot_signatures("{ [K in Cells<T>]: (p: T) => void }", "T");
    assert!(keyed.complete && keyed.has_pattern_keys);
    let nested = world.resolve_slot_signatures("Slots<T>", "T");
    assert!(nested.complete && nested.has_pattern_keys);
    assert_eq!(nested.signatures[0].payload_type.as_str(), "({ row: (T) })");
}

#[test]
fn relative_payload_imports_keep_their_original_scope() {
    let mut root = module(&[]);
    root.imports.insert(
        "Slots".into(),
        TypeImport {
            target: TypeModuleReference {
                specifier: "./types".into(),
                module: Some("src/types.ts".into()),
            },
            exported: Some("Slots".into()),
        },
    );
    let mut types = module(&[(
        "Slots",
        Some("<X>"),
        "{ extra?: (p: Data<X>) => void } & { [K in `${string}-cell`]: (p: { item: X }) => void }",
    )]);
    types.imports.insert(
        "Data".into(),
        TypeImport {
            target: TypeModuleReference {
                specifier: "./model".into(),
                module: None,
            },
            exported: Some("Model".into()),
        },
    );
    let mut world = ResolvedTypeWorld {
        root_module: "src/List.vue".into(),
        modules: FxHashMap::from_iter([
            ("src/List.vue".into(), Arc::new(root.clone())),
            ("src/types.ts".into(), Arc::new(types)),
        ]),
    };
    let slots = world.resolve_slot_signatures("Slots<T>", "T");
    assert!(slots.complete);
    assert_eq!(
        slots.signatures[0].payload_type,
        "import('./model').Model<T>"
    );
    world.root_module = "other/List.vue".into();
    world
        .modules
        .insert(world.root_module.clone(), Arc::new(root));
    assert!(!world.resolve_slot_signatures("Slots<T>", "T").complete);
}

#[test]
fn mapped_payload_prefers_a_local_alias_over_a_value_import() {
    let mut root = module(&[("Box", Some("<X>"), "{ value: X }")]);
    root.imports.insert(
        "Box".into(),
        TypeImport {
            target: TypeModuleReference {
                specifier: "./model".into(),
                module: None,
            },
            exported: Some("Box".into()),
        },
    );
    let slots = world(root).resolve_slot_signatures(
        "{ [K in `${keyof T & string}-label`]?: (p: Box<T>) => void }",
        "T",
    );
    assert!(slots.complete && slots.has_pattern_keys);
    assert_eq!(
        slots.signatures[0].payload_type.as_str(),
        "({ value: (T) })"
    );
}
