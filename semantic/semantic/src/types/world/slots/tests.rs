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
