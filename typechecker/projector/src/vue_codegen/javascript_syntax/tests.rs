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
            "a = /** @template {A} const T @template [U=B] @param {U} [y] @returns {D} */ (/** @type {T} */ x, y, /** @type {C[]} */ ...z) => x;",
        ),
        (
            "function f(a?: A, b?: B) {}",
            "/** @param {A} [a] @param {B} [b] */ function f(a, b) {}",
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
        (
            "f(); export type A = B;",
            "f(); \n/** @typedef {B} A */ void 0;",
        ),
        (
            "export type A = {\n  a: B; // note\n};",
            "/** @typedef {{   a: B;         }} A */ void 0;",
        ),
        (
            "export type A = {\n  a: `b${C}`;\n};",
            "/** @typedef {{   a: `b${C}`; }} A */ void 0;",
        ),
        (
            "export type A = {\n  /** First\n   * line.\n   * @default 1 */\n  a?: B;\n  \"b\": C;\n};",
            "/** @typedef {object} A\n * @property {B} [a] First\n * line.\n * @property {C} b \n */ void 0;",
        ),
        (
            "declare global {\n  interface ImportMeta { a: A }\n}\nf();",
            "\nf();",
        ),
        ("export type { A as A };", ""),
        ("export type { A as B };", "\n/** @typedef {A} B */ void 0;"),
    ] {
        assert_eq!(javascript(typescript), expected, "{typescript}");
    }
}

/// A typedef at the top level is an export, one inside a function is not.
#[test]
fn private_types_are_declared_where_they_are_used() {
    for (typescript, expected) in [
        (
            "type A = B;\ntype C = A[];\nfunction f() { a = b as C }",
            "\n\nfunction f() {\n/** @typedef {B} A */ void 0;\n/** @typedef {A[]} C */ void 0; a = /** @type {C} */ (b) }",
        ),
        (
            "type A = B;\ndeclare const a: A;",
            "\n{\n/** @typedef {B} A */ void 0;\nvar /** @type {A} */ a = /** @type {any} */ (null);\n}",
        ),
        (
            "type A = B;\nconst a: A = b as any;\nlet c: A = d;\nf(c);",
            "\n{\n/** @typedef {B} A */ void 0;\nvar /** @type {A} */ a = /** @type {any} */ (b);\nvar /** @type {A} */ c = d;\n}\nf(c);",
        ),
        // A declaration file cannot name a constant that a block declares.
        (
            "declare const c: typeof a;\ntype A = B;\ndeclare const a: A;\ndeclare const b: typeof a;",
            "const /** @type {typeof a} */ c = /** @type {any} */ (null);\n\n{\n/** @typedef {B} A */ void 0;\nvar /** @type {A} */ a = /** @type {any} */ (null);\n}\nconst b = a;",
        ),
        (
            "type A<T> = B;\nexport type C = A<D>;",
            "\nfunction __vize_type_C() {\n/** @template T @typedef {B} A */ void 0;\n/** @typedef {A<D>} C */ void 0;\nreturn /** @type {C} */ (/** @type {any} */ (null));\n}\n/** @typedef {ReturnType<typeof __vize_type_C>} C */ void 0;",
        ),
        ("type A = B;", ""),
        // A signature cannot see the types its body declares.
        (
            "type A = B;\nfunction f(a: A) {}",
            "/** @typedef {B} A */ void 0;\nfunction f(/** @type {A} */ a) {}",
        ),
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
        "export type A = '*/';",
        "export type A = `a\nb`;",
        "export type A = {\n  a: `${B}\r\n`;\n};",
        "export type A = 'a\\\nb';",
        "function f<T extends 'a\\\r\nb'>(x: T) {}",
        "const a = ;",
    ] {
        assert_eq!(generated_text(typescript), None, "{typescript}");
    }
}

/// Setup code sits inside a function, where TypeScript rejects `@import`.
#[test]
fn authored_import_tags_move_to_module_scope() {
    let source = "/** @import { A } from 'a' */\n/**\n * @import {\n *   B\n * } from 'b'\n * @type {B}\n */\nlet b\n/** @import { C } from '@scope/c' @type {C} */\nlet c\n/** @import { D } from './has @sign' @type {D} */\nlet d\n";
    let mut code = String::from("/// <reference lib=\"dom\" />\nf();\nfunction __setup() {\n");
    let start = code.len();
    code.push_str(source);
    code.push_str("}\n");
    let mut mappings = vec![VizeMapping::new(
        start..start + source.len(),
        0..source.len(),
    )];
    assert!(
        rewrite(
            &mut code,
            source,
            false,
            None,
            super::Coordinates {
                mappings: &mut mappings,
                mapping_meta: &mut Vec::new(),
                semantic_links: &mut [],
                prop_default_key_links: &mut [],
                generic_copies: None,
                diagnostic_ownership: None,
            },
        )
        .is_some()
    );
    assert_eq!(
        code,
        "/// <reference lib=\"dom\" />\n/** @import { A } from 'a' */ void 0;\n/** @import {      B    } from 'b' */ void 0;\n/** @import { C } from '@scope/c' */ void 0;\n/** @import { D } from './has @sign' */ void 0;\nf();\nfunction __setup() {\n/**  */\n/**\n * \n * @type {B}\n */\nlet b\n/**  @type {C} */\nlet c\n/**  @type {D} */\nlet d\n}\n"
    );
    let specifiers = mappings
        .iter()
        .filter(|row| code[row.gen_range.clone()].starts_with("@import"))
        .map(|row| &source[row.src_range.clone()])
        .collect::<Vec<_>>();
    assert_eq!(
        specifiers,
        [
            "@import { A } from 'a'",
            "@import {\n *   B\n * } from 'b'",
            "@import { C } from '@scope/c'",
            "@import { D } from './has @sign'",
        ]
    );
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
    assert!(
        rewrite(
            &mut code,
            source,
            true,
            None,
            super::Coordinates {
                mappings: &mut mappings,
                mapping_meta: &mut meta,
                semantic_links: &mut [],
                prop_default_key_links: &mut [],
                generic_copies: None,
                diagnostic_ownership: None,
            },
        )
        .is_some()
    );
    assert_eq!(
        code,
        "// @ts-check\n/** @typedef {A} T */ void 0;\n/** @type {number} */ const a = b as any\nf(a)\ng(/** @type {T} */ (a));\n(/** @type {T} */ (b));\n"
    );
    assert_eq!(authored(&code, &mappings), expected);
    assert_eq!(expected, [source, "b"]);
}

/// A declaration file names these types, so they stay exports with their own
/// names. An author's value of the same name is another thing.
#[test]
fn a_declaration_key_exports_private_types_under_their_own_names() {
    let source = "const A = 1\n";
    let mut code = String::from("type A<T> = T;\n");
    let start = code.len();
    code.push_str(source);
    code.push_str("type B = A<C>;\ntype D = B[];\nexport type { D };\nconst b: B = d as any;\n");
    let mut mappings = vec![VizeMapping::new(
        start..start + source.len(),
        0..source.len(),
    )];
    assert!(
        rewrite(
            &mut code,
            source,
            false,
            Some(0x2a),
            super::Coordinates {
                mappings: &mut mappings,
                mapping_meta: &mut Vec::new(),
                semantic_links: &mut [],
                prop_default_key_links: &mut [],
                generic_copies: None,
                diagnostic_ownership: None,
            },
        )
        .is_some()
    );
    assert_eq!(
        code,
        "/** @template T @typedef {T} __vize_A_0000002a */ void 0;\nconst A = 1\n/** @typedef {__vize_A_0000002a<C>} __vize_B_0000002a */ void 0;\n/** @typedef {__vize_B_0000002a[]} D */ void 0;\n\nconst /** @type {__vize_B_0000002a} */ b = /** @type {any} */ (d);\n"
    );
    assert_eq!(&code[mappings[0].gen_range.clone()], source);
}
