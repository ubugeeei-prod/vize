//! Naming a component must retain opaque, union and callable authored defaults.

use super::constructor_scaling::assert_strict_consumer;
use super::{
    create_case, emit_declarations, project_diagnostics, resolve_javascript_tsc,
    resolve_test_tsgo_binary, write_downstream, write_tsconfig,
};

const CASES: &[(&str, &str)] = &[
    ("Any", "const value = null as any;"),
    ("Unknown", "const value = null as unknown;"),
    ("Never", "const value = null as never;"),
    (
        "Literal",
        "type __vizeComponent0_Original = 42; const value = 42 as __vizeComponent0_Original;",
    ),
    (
        "Escaped",
        r#"type __vizeComponent0_\u004friginal = 43; const value = 43 as __vizeComponent0_\u004friginal;"#,
    ),
    (
        "PrimitiveUnion",
        "const value = null as unknown as 41 | 42;",
    ),
    (
        "ObjectUnion",
        "const value = null as unknown as { kind: 'left'; value: number } | { kind: 'right'; value: string };",
    ),
    (
        "ConstructorUnion",
        "type Left = { new(): { value: number }; kind: 'left' }; type Right = { new(): { value: string }; kind: 'right' }; const value = null as unknown as Left | Right;",
    ),
    (
        "Generic",
        "const value = <T extends { id: number }>(input: T): T => input;",
    ),
];

const CONSUMER: &str = r#"import Any from '../types/Any.vue';
import Unknown from '../types/Unknown.vue';
import Never from '../types/Never.vue';
import Literal from '../types/Literal.vue';
import Escaped from '../types/Escaped.vue';
import PrimitiveUnion from '../types/PrimitiveUnion.vue';
import ObjectUnion from '../types/ObjectUnion.vue';
import ConstructorUnion from '../types/ConstructorUnion.vue';
import Generic from '../types/Generic.vue';
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? (<T>() => T extends B ? 1 : 2) extends (<T>() => T extends A ? 1 : 2) ? true : false : false;
type Assert<T extends true> = T;
type AnyExact = Assert<Equal<typeof Any, any>>;
type UnknownExact = Assert<Equal<typeof Unknown, unknown>>;
type NeverExact = Assert<Equal<typeof Never, never>>;
type LiteralExact = Assert<Equal<typeof Literal, 42>>;
type EscapedExact = Assert<Equal<typeof Escaped, 43>>;
type PrimitiveUnionExact = Assert<Equal<typeof PrimitiveUnion, 41 | 42>>;
type ObjectKind = Assert<Equal<typeof ObjectUnion.kind, 'left' | 'right'>>;
type ObjectValue = Assert<Equal<typeof ObjectUnion.value, number | string>>;
type ConstructorKind = Assert<Equal<typeof ConstructorUnion.kind, 'left' | 'right'>>;
const input = { id: 1 as const, label: 'one' as const };
const output = Generic(input);
type GenericExact = Assert<Equal<typeof output, typeof input>>;
// @ts-expect-error a generic authored function retains its input constraint
Generic({ missing: true });
// @ts-expect-error unknown must not become an indexable component
Unknown.nonexistent;
// @ts-expect-error a literal default does not acquire a construct signature
new Literal();
// @ts-expect-error a union's value does not lose its string branch
const onlyNumber: number = ObjectUnion.value;
void [input, output, onlyNumber];
"#;

#[test]
fn named_declarations_preserve_authored_type_identity_and_fallbacks() {
    let Some(tsgo) = resolve_test_tsgo_binary() else {
        return;
    };
    let owned: Vec<_> = CASES
        .iter()
        .map(|(name, script)| {
            (
                format!("src/{name}.vue"),
                format!("<script lang=\"ts\">\n{script}\nexport default value;\n</script>\n<template><span /></template>\n"),
            )
        })
        .collect();
    let files: Vec<_> = owned
        .iter()
        .map(|(name, source)| (name.as_str(), source.as_str()))
        .collect();
    let root = create_case("options-api-named-type-identity", &files);
    write_tsconfig(&root);
    assert!(project_diagnostics(&root, true).is_empty());
    emit_declarations(&root, &root.join("types"), true, false);
    let downstream = write_downstream(&root, CONSUMER);
    assert_strict_consumer(&tsgo, &downstream);
    if let Some(tsc) = resolve_javascript_tsc() {
        assert_strict_consumer(&tsc, &downstream);
    }
    let _ = std::fs::remove_dir_all(root);
}
