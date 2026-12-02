use super::super::parse;
use vize_l0::{Allocator, Span};

#[test]
fn unused_generated_name_bindings_keep_exact_host_and_setup_spans() {
    for (source, expected) in [
        (
            "export function App(render) @{ <div /> }",
            &["App", "render"][..],
        ),
        (
            "export function App() @{ const render = 1; <div /> }",
            &["App", "render"][..],
        ),
        (
            "const _template = 1; export function App() @{ <div /> }",
            &["_template", "App"][..],
        ),
        (
            "export function App(_tsrxComponent) @{ <div /> }",
            &["App", "_tsrxComponent"][..],
        ),
    ] {
        let arena = Allocator::default();
        let module = parse(&arena, source);
        assert!(module.is_clean(), "{:?}", module.diagnostics());
        let rows = expected
            .iter()
            .map(|name| {
                let start = source.find(name).unwrap() as u32;
                (*name, Span::new(start, start + name.len() as u32))
            })
            .collect::<alloc::vec::Vec<_>>();
        assert_eq!(module.runtime_bindings(), rows);
    }
}

#[test]
fn imports_destructuring_default_functions_rest_and_setup_declarations_are_runtime_bindings() {
    let source = "import Imported, { original as alias, type TypeOnly, literal } from 'pkg';\nimport * as Names from 'pkg';\nexport function App({ key: renamed = (() => { const nested = 1; return nested; })(), ...rest }: Props) @{ const [first, ...tail] = list; function local({value}: Kind) {} <span /> }";
    let expected = [
        "Imported", "alias", "literal", "Names", "App", "renamed", "nested", "rest", "first",
        "tail", "local", "value",
    ];
    let arena = Allocator::default();
    let module = parse(&arena, source);
    assert!(module.is_clean(), "{:?}", module.diagnostics());
    let rows = expected
        .iter()
        .map(|name| {
            let start = source.find(name).unwrap() as u32;
            (*name, Span::new(start, start + name.len() as u32))
        })
        .collect::<alloc::vec::Vec<_>>();
    assert_eq!(module.runtime_bindings(), rows);
}

#[test]
fn pure_types_ambient_names_literals_properties_and_tags_do_not_fabricate_bindings() {
    let source = "import type { Thing as render } from 'pkg';\nimport { type Other as _template } from 'pkg';\ntype _tsrxComponent = { render: string };\ninterface Kind { _template: number }\ndeclare const ambient: number;\ndeclare function ambientFn(argument: Kind): void;\ndeclare class Ambient { method(phantom: Kind): void; }\nexport function App<T extends Kind>(props: Kind) @{ const object = { render: '_template', _tsrxComponent: 'render' }; <FakeTag render=\"_template\">{'render'}</FakeTag> }";
    let arena = Allocator::default();
    let module = parse(&arena, source);
    assert!(module.is_clean(), "{:?}", module.diagnostics());
    let rows = ["App", "props", "object"]
        .iter()
        .map(|name| {
            let start = source.find(name).unwrap() as u32;
            (*name, Span::new(start, start + name.len() as u32))
        })
        .collect::<alloc::vec::Vec<_>>();
    assert_eq!(module.runtime_bindings(), rows);
}

#[test]
fn every_retained_directive_head_branch_and_catch_is_queried_below_l2() {
    let source = "const view = <div>\n@if (flag) { const branch = 1; <span /> } @else { const alternate = 2; <span /> }\n@for (const { id: item } of rows; index idx; key item) { const local = 0; <span /> } @empty { const vacant = 1; <span /> }\n@switch (mode) { @case 'a': { const chosen = 1; <span /> } @default: { const fallback = 0; <span /> } }\n@try { const attempted = 1; <span /> } @pending { const pendingValue = 1; <span /> } @catch (error, reset) { const recovered = 1; <span /> }\n</div>;";
    let expected = [
        "view",
        "branch",
        "alternate",
        "item",
        "idx",
        "local",
        "vacant",
        "chosen",
        "fallback",
        "attempted",
        "pendingValue",
        "error",
        "reset",
        "recovered",
    ];
    let arena = Allocator::default();
    let module = parse(&arena, source);
    assert!(module.is_clean(), "{:?}", module.diagnostics());
    let rows = expected
        .iter()
        .map(|name| {
            let start = source.find(name).unwrap() as u32;
            (*name, Span::new(start, start + name.len() as u32))
        })
        .collect::<alloc::vec::Vec<_>>();
    assert_eq!(module.runtime_bindings(), rows);
}

#[test]
fn embedded_functions_and_nested_region_placeholders_keep_their_actual_bindings() {
    let source = "const view = <span title={(function AttrFactory(value) { return value; })(input)}>{(function ChildFactory(child) { return child; })(input)}{items.map((item) => <small />)}</span>;";
    let expected = [
        "view",
        "AttrFactory",
        "value",
        "ChildFactory",
        "child",
        "item",
    ];
    let arena = Allocator::default();
    let module = parse(&arena, source);
    assert!(module.is_clean(), "{:?}", module.diagnostics());
    let rows = expected
        .iter()
        .map(|name| {
            let start = if *name == "item" {
                source.find("(item)").unwrap() as u32 + 1
            } else {
                source.find(name).unwrap() as u32
            };
            (*name, Span::new(start, start + name.len() as u32))
        })
        .collect::<alloc::vec::Vec<_>>();
    assert_eq!(module.runtime_bindings(), rows);
}

#[test]
fn repeated_nested_parameter_bindings_are_kept_but_references_are_not_added() {
    let source = "function outer(same) { return function inner(same) { return same; }; }";
    let arena = Allocator::default();
    let module = parse(&arena, source);
    assert!(module.is_clean(), "{:?}", module.diagnostics());
    let first = source.find("same").unwrap() as u32;
    let second = source.find("inner(same").unwrap() as u32 + 6;
    let outer = source.find("outer").unwrap() as u32;
    let inner = source.find("inner").unwrap() as u32;
    assert_eq!(
        module.runtime_bindings(),
        alloc::vec![
            ("outer", Span::new(outer, outer + 5)),
            ("same", Span::new(first, first + 4)),
            ("inner", Span::new(inner, inner + 5)),
            ("same", Span::new(second, second + 4)),
        ]
    );
}

#[test]
fn unicode_and_escaped_identifier_rows_keep_authored_utf8_spans() {
    let source = "// é😀\r\nconst \\u0072ender = 1; const テキスト = 2;";
    let arena = Allocator::default();
    let module = parse(&arena, source);
    assert!(module.is_clean(), "{:?}", module.diagnostics());
    let escaped = source.find("\\u0072ender").unwrap() as u32;
    let unicode = source.find("テキスト").unwrap() as u32;
    assert_eq!(
        module.runtime_bindings(),
        alloc::vec![
            ("render", Span::new(escaped, escaped + 11)),
            (
                "テキスト",
                Span::new(unicode, unicode + "テキスト".len() as u32)
            ),
        ]
    );
}

#[test]
fn runtime_enum_namespace_and_import_equals_are_distinct_from_erased_declarations() {
    let source = "import Alias = require('pkg');\nimport type TypeAlias = require('types');\nenum Enum { Key = 1 }\nnamespace Namespace { export const member = 1; }\ndeclare module 'ambient' { const erased: string; }\nabstract class Base { abstract method(ghost: string): void; real(actual: string) {} }";
    let expected = ["Alias", "Enum", "Namespace", "member", "Base", "actual"];
    let arena = Allocator::default();
    let module = parse(&arena, source);
    assert!(module.is_clean(), "{:?}", module.diagnostics());
    let rows = expected
        .iter()
        .map(|name| {
            let start = source.find(name).unwrap() as u32;
            (*name, Span::new(start, start + name.len() as u32))
        })
        .collect::<alloc::vec::Vec<_>>();
    assert_eq!(module.runtime_bindings(), rows);
}

#[test]
fn type_only_import_alias_is_a_syntactic_collision_even_without_a_runtime_binding() {
    let source =
        "import type { Thing as _template } from 'pkg'; export function App() @{ <div /> }";
    let arena = Allocator::default();
    let module = parse(&arena, source);
    assert!(module.is_clean(), "{:?}", module.diagnostics());
    let alias = source.find("_template").unwrap() as u32;
    let app = source.find("App").unwrap() as u32;
    assert_eq!(
        module.binding_identifiers(),
        alloc::vec![
            ("_template", Span::new(alias, alias + 9)),
            ("App", Span::new(app, app + 3)),
        ]
    );
    assert_eq!(
        module.runtime_bindings(),
        alloc::vec![("App", Span::new(app, app + 3))]
    );
}

#[test]
fn syntactic_query_includes_interfaces_aliases_generic_and_function_type_parameters() {
    let source = "import { type Thing as _template, live as value } from 'pkg'; interface _withSsrRender { property: string } type _tsrxComponent<Generic> = (render: Generic) => void; export function App<_defineVaporComponent>(props: Kind) @{ <div /> }";
    let arena = Allocator::default();
    let module = parse(&arena, source);
    assert!(module.is_clean(), "{:?}", module.diagnostics());
    for (actual, expected) in [
        (
            module.binding_identifiers(),
            &[
                "_template",
                "value",
                "_withSsrRender",
                "_tsrxComponent",
                "Generic",
                "render",
                "App",
                "_defineVaporComponent",
                "props",
            ][..],
        ),
        (module.runtime_bindings(), &["value", "App", "props"][..]),
    ] {
        let rows = expected
            .iter()
            .map(|name| {
                let start = source.find(name).unwrap() as u32;
                (*name, Span::new(start, start + name.len() as u32))
            })
            .collect::<alloc::vec::Vec<_>>();
        assert_eq!(actual, rows);
    }
}

#[test]
fn all_bindings_still_excludes_type_property_keys_literals_and_static_markup_names() {
    let source = "type Alias = { render: string; _template: number }; interface Shape { _tsrxComponent: string } const values = { render: '_template', _tsrxComponent: 'render' }; const factory = <StaticName render=\"_template\">{'_withSsrRender'}</StaticName>;";
    let arena = Allocator::default();
    let module = parse(&arena, source);
    assert!(module.is_clean(), "{:?}", module.diagnostics());
    let rows = ["Alias", "Shape", "values", "factory"]
        .iter()
        .map(|name| {
            let start = source.find(name).unwrap() as u32;
            (*name, Span::new(start, start + name.len() as u32))
        })
        .collect::<alloc::vec::Vec<_>>();
    assert_eq!(module.binding_identifiers(), rows);
}

#[test]
fn type_bindings_in_retained_setup_and_opening_type_arguments_use_the_shared_region_walk() {
    let source = "export function App() @{ type LocalType = (typed: string) => void; interface LocalFace { key: string } <List<(arg: number) => void> /> }";
    let arena = Allocator::default();
    let module = parse(&arena, source);
    assert!(module.is_clean(), "{:?}", module.diagnostics());
    let rows = ["App", "LocalType", "typed", "LocalFace", "arg"]
        .iter()
        .map(|name| {
            let start = source.find(name).unwrap() as u32;
            (*name, Span::new(start, start + name.len() as u32))
        })
        .collect::<alloc::vec::Vec<_>>();
    assert_eq!(module.binding_identifiers(), rows);
    let start = source.find("App").unwrap() as u32;
    assert_eq!(
        module.runtime_bindings(),
        alloc::vec![("App", Span::new(start, start + 3))]
    );
}

#[test]
fn ambient_signatures_are_syntactic_bindings_and_remain_absent_from_runtime_rows() {
    let source = "declare function _withSsrRender(ambient: string): void; declare class _tsrxComponent { method(signature: string): void; }";
    let arena = Allocator::default();
    let module = parse(&arena, source);
    assert!(module.is_clean(), "{:?}", module.diagnostics());
    let rows = ["_withSsrRender", "ambient", "_tsrxComponent", "signature"]
        .iter()
        .map(|name| {
            let start = source.find(name).unwrap() as u32;
            (*name, Span::new(start, start + name.len() as u32))
        })
        .collect::<alloc::vec::Vec<_>>();
    assert_eq!(module.binding_identifiers(), rows);
    assert_eq!(module.runtime_bindings(), []);
}
