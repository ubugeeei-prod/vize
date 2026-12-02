use super::{OriginalTypeDeclarations, OriginalTypeQueryError};
use alloc::format;
use oxc_span::SourceType;
use vize_atelier_sfc::script::ScriptCompileContext;
use vize_l0::{Allocator, SourceRoot};
use vize_l1::embed::authored_program::AuthoredProgram;

fn observe(body: &str) -> OriginalTypeDeclarations {
    let source = format!("<!--帧🧪-->\r\n<script setup lang='ts'>{body}</script>");
    let start = source.find(body).unwrap();
    let arena = Allocator::new();
    let original = AuthoredProgram::parse(
        &arena,
        SourceRoot::new(&source)
            .unwrap()
            .block(&source[start..start + body.len()], start as u32)
            .unwrap(),
        SourceType::from_path("script.ts").unwrap(),
    );
    OriginalTypeDeclarations::observe(&original).unwrap()
}
fn index(owner: &OriginalTypeDeclarations, name: &str) -> usize {
    owner
        .declarations()
        .iter()
        .position(|row| row.name == name)
        .unwrap()
}

#[test]
fn original_local_property_queries_match_the_independent_compatibility_module_parser() {
    let body = "interface Base { inherited: string; shared?: number } interface Root extends Base { shared: number; 1e21?: boolean; ['cooked']: string; footer(props: { count: number }): unknown; get ignored(): string; set ignored(value: string) } type Choice = Root | { shared?: boolean; other: 'a' | 'b' }; type Utility = Pick<Required<Choice>, 'shared' | 'inherited'>; type T = { captured: number }; type Bound<T extends string = string> = T; type Loop = Loop; interface Merged { first: string } interface Merged { second: number }";
    let owner = observe(body);
    // The oracle owns its separate original parse and its existing string APIs.
    // No module rows, expressions or results are projected from native facts.
    let world =
        ScriptCompileContext::new(body).resolve_type_world("/native-type-queries/App.vue", None);
    for name in [
        "Base", "Root", "Choice", "Utility", "Bound", "Loop", "Merged",
    ] {
        let query = owner.query(index(&owner, name)).unwrap();
        assert_eq!(
            owner.local_properties(&query, &world.root_module).unwrap(),
            world.resolve_properties(name),
            "whole ordered property result for {name}"
        );
    }
    let root = owner
        .local_properties(
            &owner.query(index(&owner, "Root")).unwrap(),
            &world.root_module,
        )
        .unwrap();
    assert!(root.complete);
    assert_eq!(
        root.properties
            .iter()
            .map(|row| row.name.as_str())
            .collect::<alloc::vec::Vec<_>>(),
        ["inherited", "shared", "1e+21", "cooked", "footer"]
    );
    assert_eq!(root.properties[4].prop_type.as_deref(), Some("unknown"));
}

#[test]
fn original_local_event_queries_match_whole_compatibility_results_in_source_order() {
    let body = "interface Base { (e: 'open' | 'close', value: string): void } interface Events extends Base { save: [id: number]; finish(): void; (e: 1 | true | 12n): void } type PartialEvents = Events | ((event: string) => void); type ReferenceArguments = Events<string>; type EventLoop = EventLoop; type Unsupported = { [name: string]: unknown }";
    let owner = observe(body);
    let world =
        ScriptCompileContext::new(body).resolve_type_world("/native-type-queries/Events.vue", None);
    for name in [
        "Base",
        "Events",
        "PartialEvents",
        "ReferenceArguments",
        "EventLoop",
        "Unsupported",
    ] {
        let query = owner.query(index(&owner, name)).unwrap();
        assert_eq!(
            owner.local_events(&query, &world.root_module).unwrap(),
            world.resolve_events(name),
            "whole ordered event result for {name}"
        );
    }
    let events = owner
        .local_events(
            &owner.query(index(&owner, "Events")).unwrap(),
            &world.root_module,
        )
        .unwrap();
    assert!(events.complete);
    assert_eq!(
        events.events,
        ["open", "close", "save", "finish", "1", "true", "12"]
    );
}

#[test]
fn local_contracts_never_capture_generic_binders_or_claim_unresolved_imports() {
    let body = "type T = { outer: [] }; type Bound<T> = T; type Imported = import('./not-found', { with: { 'resolution-mode': 'import' } }).Props<string>; type Mapped = { [K in 'a' | 'b']: string }";
    let owner = observe(body);
    for name in ["Bound", "Imported", "Mapped"] {
        let query = owner.query(index(&owner, name)).unwrap();
        let props = owner.local_properties(&query, "root").unwrap();
        let events = owner.local_events(&query, "root").unwrap();
        assert!(
            !props.complete && !events.complete,
            "unsupported original syntax remains explicit: {name}"
        );
        assert!(props.properties.is_empty() && events.events.is_empty());
    }
}

#[test]
fn mutable_public_worlds_and_equal_source_bytes_cannot_forge_an_original_query() {
    let body = "type Contract = { name: string }";
    let first = observe(body);
    let second = observe(body);
    let query = first.query(0).unwrap();
    let mut public = ScriptCompileContext::new(body)
        .resolve_type_world("/native-type-queries/Mutable.vue", None);
    public.modules.clear();
    assert!(
        first
            .local_properties(&query, &public.root_module)
            .unwrap()
            .complete
    );
    assert_eq!(
        second.local_properties(&query, &public.root_module),
        Err(OriginalTypeQueryError::ForeignOwner)
    );
    assert_eq!(
        second.local_events(&query, &public.root_module),
        Err(OriginalTypeQueryError::ForeignOwner)
    );
}

#[test]
fn separate_original_blocks_keep_distinct_property_types_and_foreign_query_refusals() {
    let ordinary = "interface Contract { ordinary: string }";
    let setup = "interface Contract { setup?: number }";
    let source = format!(
        "<!--帧-->\r\n<script lang='ts'>{ordinary}</script>\r\n<script setup lang='ts'>{setup}</script>"
    );
    let arena = Allocator::new();
    let root = SourceRoot::new(&source).unwrap();
    let observe_block = |body: &str| {
        let start = source.find(body).unwrap();
        let original = AuthoredProgram::parse(
            &arena,
            root.block(&source[start..start + body.len()], start as u32)
                .unwrap(),
            SourceType::from_path("script.ts").unwrap(),
        );
        OriginalTypeDeclarations::observe(&original).unwrap()
    };
    let ordinary = observe_block(ordinary);
    let setup = observe_block(setup);
    assert!(ordinary.block_span().end < setup.block_span().start);
    let ordinary_query = ordinary.query(0).unwrap();
    let setup_query = setup.query(0).unwrap();
    assert_eq!(
        ordinary
            .local_properties(&ordinary_query, "ordinary")
            .unwrap()
            .properties[0]
            .name,
        "ordinary"
    );
    let setup_props = setup.local_properties(&setup_query, "setup").unwrap();
    assert_eq!(setup_props.properties[0].name, "setup");
    assert_eq!(
        setup_props.properties[0].prop_type.as_deref(),
        Some("number")
    );
    assert!(setup_props.properties[0].optional);
    assert_eq!(
        ordinary.local_properties(&setup_query, "ordinary"),
        Err(OriginalTypeQueryError::ForeignOwner)
    );
}

#[test]
fn imported_utilities_refuse_while_genuine_unshadowed_and_value_only_utilities_stay_supported() {
    for (name, arguments) in [
        ("Partial", "<{ value: string }>"),
        ("Required", "<{ value?: string }>"),
        ("Readonly", "<{ value: string }>"),
        ("Pick", "<{ value: string; other: number }, 'value'>"),
        ("Omit", "<{ value: string; other: number }, 'other'>"),
    ] {
        for prefix in [
            format!("const {name} = 0;"),
            format!("function {name}() {{}}"),
            alloc::string::String::new(),
        ] {
            let body = format!("{prefix} type Root = {name}{arguments};");
            let owner = observe(&body);
            let world = ScriptCompileContext::new(&body)
                .resolve_type_world("/native-type-queries/Utility.vue", None);
            let result = owner
                .local_properties(
                    &owner.query(index(&owner, "Root")).unwrap(),
                    &world.root_module,
                )
                .unwrap();
            assert_eq!(
                result,
                world.resolve_properties("Root"),
                "whole unshadowed/value-only {name} result"
            );
            assert!(result.complete);
            assert_eq!(result.properties.len(), 1);
            assert_eq!(result.properties[0].name, "value");
        }
        for import in [
            format!("import type {{ {name} }} from './not-a-real-native-type-module';"),
            format!("import {{ {name} }} from './not-a-real-native-type-module';"),
        ] {
            let body = format!("{import} type Root = {name}{arguments};");
            let owner = observe(&body);
            let world = ScriptCompileContext::new(&body)
                .resolve_type_world("/native-type-queries/Utility.vue", None);
            let result = owner
                .local_properties(
                    &owner.query(index(&owner, "Root")).unwrap(),
                    &world.root_module,
                )
                .unwrap();
            assert_eq!(
                result,
                world.resolve_properties("Root"),
                "whole unresolved imported {name} result"
            );
            assert!(!result.complete);
            assert!(result.properties.is_empty());
        }
    }
}

#[test]
fn unsupported_type_bindings_and_global_augmentations_expose_the_legacy_false_complete_result() {
    use vize_l2::analysis::type_contracts::{ScopedTypeProperties, ScopedTypeProperty};
    for prefix in [
        "class Partial {}",
        "enum Partial { Value }",
        "namespace Partial { export type Nested = string }",
        "import Partial = require('./not-a-real-native-type-module');",
        "export {}; declare global { type Partial<T> = T }",
        "declare module 'host' { global { interface Partial<T> { custom: T } } }",
    ] {
        let body = format!("{prefix} type Root = Partial<{{ value: string }}>;");
        let owner = observe(&body);
        let world = ScriptCompileContext::new(&body)
            .resolve_type_world("/native-type-queries/UnsupportedUtility.vue", None);
        let native = owner
            .local_properties(
                &owner.query(index(&owner, "Root")).unwrap(),
                &world.root_module,
            )
            .unwrap();
        assert_eq!(
            native,
            ScopedTypeProperties::default(),
            "native query cannot mint utility authority for {prefix}"
        );
        // Preserve and expose this compatibility limitation instead of treating
        // the existing string parser as proof of native completeness.
        assert_eq!(
            world.resolve_properties("Root"),
            ScopedTypeProperties {
                complete: true,
                properties: alloc::vec![ScopedTypeProperty {
                    name: vize_l0::CompactString::new("value"),
                    prop_type: Some(vize_l0::CompactString::new("string")),
                    optional: true,
                    module: world.root_module.clone()
                }]
            },
            "whole known legacy contrast for {prefix}"
        );
    }
}

#[test]
fn unsupported_ambient_module_ranges_refuse_utility_authority_without_a_nested_walk() {
    let ambient = "declare module 'host' { global { interface Partial<T> { custom: T } } }";
    let body = format!(
        "{ambient} type Root = Partial<{{ value: string }}>; interface Known {{ own: number }}"
    );
    let owner = observe(&body);
    assert_eq!(owner.scope_issues().len(), 1);
    assert_eq!(owner.text(owner.scope_issues()[0]), Some(ambient));
    assert_eq!(
        owner
            .scope_bindings()
            .iter()
            .map(|row| row.name.as_str())
            .collect::<alloc::vec::Vec<_>>(),
        ["Root", "Known"]
    );
    let query = owner.query(index(&owner, "Root")).unwrap();
    assert!(!owner.local_properties(&query, "root").unwrap().complete);
    let known = owner
        .local_properties(&owner.query(index(&owner, "Known")).unwrap(), "root")
        .unwrap();
    assert!(known.complete);
    assert_eq!(known.properties[0].name, "own");
}

#[test]
fn original_scope_binding_names_spans_kinds_and_global_refusal_ranges_are_retained() {
    use vize_l2::analysis::type_contracts::TypeScopeBindingKind;
    let body = "import type { Partial as \\u0050artial } from './missing'; class Required {} enum Readonly { A } namespace Pick {} const Omit = 0; function ValueOnly() {} type Root = Partial<{ value: string }>; declare global { interface GlobalName {} }";
    let owner = observe(body);
    let rows = owner.scope_bindings();
    assert_eq!(
        rows.iter()
            .map(|row| (row.name.as_str(), row.kind))
            .collect::<alloc::vec::Vec<_>>(),
        [
            ("Partial", TypeScopeBindingKind::Import { type_only: true }),
            ("Required", TypeScopeBindingKind::Class),
            ("Readonly", TypeScopeBindingKind::Enum),
            ("Pick", TypeScopeBindingKind::Namespace),
            ("Root", TypeScopeBindingKind::Alias),
        ]
    );
    assert_eq!(owner.text(rows[0].span), Some("\\u0050artial"));
    assert_eq!(owner.scope_issues().len(), 1);
    assert_eq!(
        owner.text(owner.scope_issues()[0]),
        Some("declare global { interface GlobalName {} }")
    );
}
