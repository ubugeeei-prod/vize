use super::{generated_text, rewrite};
use crate::virtual_ts::{ProjectionMeta, VizeMapping};
use vize_carton::String;

fn javascript(code: &str) -> String {
    generated_text(code).unwrap_or_else(|| panic!("refused: {code}"))
}

#[test]
fn every_generated_type_moves_into_a_comment() {
    for (typescript, expected) in [
        ("const a: A = b;", "const /** @type {A} */ a = b;"),
        (
            "var a: A = b as any;",
            "var /** @type {A} */ a = /** @type {any} */ (b);",
        ),
        (
            "const a = (void 0) as unknown as A;",
            "const a = /** @type {A} */ (/** @type {unknown} */ ((void 0)));",
        ),
        ("f({ a } as const);", "f(/** @type {const} */ ({ a }));"),
        ("f(a satisfies A);", "f(/** @satisfies {A} */ (a));"),
        (
            "f(null!);",
            "f(/** @type {never} */ (/** @type {any} */ (null)));",
        ),
        (
            "f(a.b!);",
            "f(/** @type {NonNullable<typeof a.b>} */ (a.b));",
        ),
        ("f<A, B>(a);", ";/** @type {typeof f<A, B>} */ (f)(a);"),
        (
            "a = new C<A>(b);",
            "a = new /** @type {typeof C<A>} */ (C)(b);",
        ),
        (
            "declare const a: typeof b;",
            "const /** @type {typeof b} */ a = /** @type {any} */ (null);",
        ),
        (
            "let a!: A;",
            "let /** @type {A} */ a = /** @type {any} */ (null);",
        ),
        (
            "a = <const T extends A, U = B>(x: T, y?: U, ...z: C[]): D => x;",
            "a = /** @template {A} const T @template [U=B] @returns {D} */ (/** @type {T} */ x, /** @type {U=} */ y, /** @type {C[]} */ ...z) => x;",
        ),
        (
            "function f(this: A, b: B) { return this }",
            "/** @this {A} */ function f(/** @type {B} */ b) { return this }",
        ),
        (
            "a = { f<T>(x: T): T { return x } };",
            "a = { /** @template T @returns {T} */ f(/** @type {T} */ x) { return x } };",
        ),
        (
            "function f(a: A): B; function f<T>(a: T): C; function f(a: any) { return a }",
            "const /** @type {{ (a: A): B; <T>(a: T): C; }} */ f = /** @type {any} */ (null);  ",
        ),
        (
            "import type {} from \"m\";",
            "/** @import {} from \"m\" */ void 0;",
        ),
        (
            "import type { A as B } from 'm'",
            "/** @import { A as B } from 'm' */ void 0;",
        ),
        (
            "export type A<T = B> = C<T>;",
            "/** @template [T=B] @typedef {C<T>} A */ void 0;",
        ),
        ("f(); type A = B;", "f(); \n/** @typedef {B} A */ void 0;"),
        (
            "type A = {\n  a: B; // note\n};",
            "/** @typedef {{   a: B;         }} A */ void 0;",
        ),
        ("export type { A as A };", ""),
        ("export type { A as B };", "\n/** @typedef {A} B */ void 0;"),
    ] {
        assert_eq!(javascript(typescript), expected, "{typescript}");
    }
}

#[test]
fn syntax_without_a_comment_form_keeps_the_module_typescript() {
    for typescript in [
        "enum A { B }",
        "namespace A { export const b = 1 }",
        "interface A { b: B }",
        "class A { b: B }",
        "import { type A } from 'm';",
        "f().g!;",
        "f()<A>(b);",
        "type A = '*/';",
        "const a = ;",
    ] {
        assert_eq!(generated_text(typescript), None, "{typescript}");
    }
}

/// The author's own script and template text stays as written, TypeScript
/// syntax included, and each row still names the same bytes.
#[test]
fn authored_text_is_copied_and_its_rows_follow_it() {
    let source = "/** @type {number} */ const a = b as any\nf(a)\n";
    let mut code = String::from("type T = A;\n");
    let script = code.len()..code.len() + source.len();
    code.push_str(source);
    code.push_str("g(a as T);\n(b as T);\n");
    let template = code.rfind("(b as").unwrap() + 1;
    let mut mappings = vec![
        VizeMapping::new(script, 0..source.len()),
        VizeMapping::new(template..template + 1, 32..33),
    ];
    let mut meta = vec![ProjectionMeta::default(); 2];
    let before = code.clone();
    let authored = |code: &str, rows: &[VizeMapping]| {
        rows.iter()
            .map(|row| String::from(&code[row.gen_range.clone()]))
            .collect::<Vec<_>>()
    };
    let expected = authored(&before, &mappings);
    assert!(rewrite(
        &mut code,
        source,
        true,
        super::Coordinates {
            mappings: &mut mappings,
            mapping_meta: &mut meta,
            semantic_links: &mut [],
            prop_default_key_links: &mut [],
            diagnostic_ownership: None,
        },
    ));
    assert_eq!(
        code,
        "// @ts-check\n/** @typedef {A} T */ void 0;\n/** @type {number} */ const a = b as any\nf(a)\ng(/** @type {T} */ (a));\n(/** @type {T} */ (b));\n"
    );
    assert_eq!(authored(&code, &mappings), expected);
    assert_eq!(expected, [source, "b"]);
}
