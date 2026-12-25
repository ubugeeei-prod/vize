//! Enum flows whose receiver names no enum itself: the enum comes from a
//! package, sits inside a union, or replaces a type parameter. Senders and
//! receivers that can hold no enum are settled without asking the checker, so
//! each case also passes such arguments beside the unsafe one.
use super::{corsa_available, lint_sfc_with_corsa};
use crate::{LintPreset, Linter};
use std::path::Path;

const RULE: &str = "type/no-unsafe-enum-assignment";

const PACKAGE: &str = "export declare enum Fruit { Apple = 0, Banana = 1 }
export declare const enum Size { Small = 'small', Large = 'large' }
export interface Basket { label: string; content: { fruit: Fruit } }
export interface Box<T> { value: T }
export type Choice = Fruit | string | undefined;
export declare function pick(done: () => void, ready: boolean, fruit: Fruit): void;
export declare function fill(basket: Basket): void;
export declare function wrap<T extends Fruit | boolean>(value: T): T;
export declare function put<T>(box: Box<T>, value: T): void;
export declare const fruits: Box<Fruit>;
export declare const count: number;
export declare const loose: { label: string; content: { fruit: number } };
";

fn reported(component: &str) -> Vec<(String, String)> {
    reported_beside(component, &[])
}

/// The enum rule's reports with `others` enabled too, whose facts it can see.
fn reported_beside(component: &str, others: &[&str]) -> Vec<(String, String)> {
    let workspace = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../target/vize-tests");
    std::fs::create_dir_all(&workspace).expect("test workspace");
    let project = tempfile::Builder::new()
        .prefix("enum-receivers-")
        .tempdir_in(workspace)
        .expect("temporary project");
    let source_dir = project.path().join("src");
    let package = project.path().join("node_modules/fruit-types");
    std::fs::create_dir_all(&source_dir).expect("source directory");
    std::fs::create_dir_all(&package).expect("package directory");
    // The project's own manifest roots the session, so its `node_modules`
    // resolves the package.
    std::fs::write(
        project.path().join("package.json"),
        r#"{"name":"enum-receivers","private":true}"#,
    )
    .expect("manifest");
    std::fs::write(
        project.path().join("tsconfig.json"),
        r#"{"compilerOptions":{"module":"ESNext","moduleResolution":"Bundler","strict":true,"target":"ESNext","noEmit":true},"include":["src/**/*.ts","src/**/*.vue"]}"#,
    )
    .expect("tsconfig");
    std::fs::write(
        package.join("package.json"),
        r#"{"name":"fruit-types","version":"1.0.0","types":"index.d.ts"}"#,
    )
    .expect("package manifest");
    std::fs::write(package.join("index.d.ts"), PACKAGE).expect("package types");
    let path = source_dir.join("Receivers.vue");
    std::fs::write(&path, component).expect("component");
    let rules = std::iter::once(&RULE)
        .chain(others)
        .map(|rule| (*rule).into())
        .collect();
    let linter = Linter::with_preset(LintPreset::Opinionated).with_enabled_rules(Some(rules));
    let result = lint_sfc_with_corsa(&linter, component, path.to_str().expect("UTF-8 path"));
    let mut found = result
        .diagnostics
        .iter()
        .filter(|diagnostic| diagnostic.rule_name == RULE)
        .map(|diagnostic| {
            let text = &component[diagnostic.start as usize..diagnostic.end as usize];
            (
                diagnostic.start,
                text.to_string(),
                diagnostic.message.to_string(),
            )
        })
        .collect::<Vec<_>>();
    found.sort();
    found
        .into_iter()
        .map(|(_, text, message)| {
            let name = message.rsplit("expected enum ").next().unwrap_or_default();
            (text, name.to_string())
        })
        .collect()
}

fn expected(cases: &[(&str, &str)]) -> Vec<(String, String)> {
    cases
        .iter()
        .map(|(text, name)| ((*text).to_string(), (*name).to_string()))
        .collect()
}

#[test]
fn enums_declared_in_a_package_are_found_beside_settled_arguments() {
    if !corsa_available() {
        return;
    }
    let component = r#"<script setup lang="ts">
import { Fruit, Size, count, fill, loose, pick } from "fruit-types";
pick(() => {}, true, 1);
pick(() => {}, true, count);
pick(() => {}, true, Fruit.Apple);
fill(loose);
let size: Size = Size.Small;
size = "large" as string as Size;
void size;
</script>
"#;
    assert_eq!(
        reported(component),
        expected(&[
            ("1", "'Fruit'."),
            ("count", "'Fruit'."),
            ("loose", "'Fruit'."),
            (r#""large" as string as Size"#, "'Size'."),
        ])
    );
}

#[test]
fn unions_report_only_values_that_an_enum_member_would_take() {
    if !corsa_available() {
        return;
    }
    let component = r#"<script setup lang="ts">
import { count, type Choice, type Fruit } from "fruit-types";
let maybe: Fruit | undefined;
maybe = count;
maybe = undefined;
let choice: Choice;
choice = count as never as number as 1;
choice = "any text";
let plain: string | number | undefined;
plain = count;
const options: { fruit?: Fruit; done: boolean }[] = [{ fruit: count, done: true }];
const inferred = [{ fruit: count, done: true }];
void [maybe, choice, plain, options, inferred];
</script>
"#;
    assert_eq!(
        reported(component),
        expected(&[
            ("maybe = count", "'Fruit'."),
            ("choice = count as never as number as 1", "'Fruit'."),
            ("fruit: count", "'Fruit'."),
        ])
    );
}

#[test]
fn a_type_parameter_receives_the_enum_it_is_replaced_with() {
    if !corsa_available() {
        return;
    }
    let component = r#"<script setup lang="ts">
import { count, fruits, put, wrap, type Box, type Fruit } from "fruit-types";
put(fruits, 0);
put({ value: count }, count);
wrap<Fruit>(1);
wrap(true);
const box: Box<Fruit> = { value: 1 };
declare const numbers: Box<number>;
const copied: Box<Fruit> = numbers;
void [box, copied];
</script>
"#;
    assert_eq!(
        reported(component),
        expected(&[
            ("0", "'Fruit'."),
            ("1", "'Fruit'."),
            ("value: 1", "'Fruit'."),
            ("copied: Box<Fruit> = numbers", "'Fruit'."),
        ])
    );
}

/// A branded number is number-like and template text is string-like, as
/// typescript-eslint reads them. A change in place has no value to compare.
#[test]
fn branded_values_template_text_and_mutations_are_reported() {
    if !corsa_available() {
        return;
    }
    let component = r#"<script setup lang="ts">
import { Fruit, type Size } from "fruit-types";
declare const branded: number & { readonly brand: "count" };
declare const text: `s${string}`;
let fruit: Fruit | undefined;
fruit = branded;
const size = text as Size;
let ripe: Fruit = Fruit.Apple;
ripe += 1;
ripe++;
let count = 0;
count += 1;
void [fruit, size, ripe, count];
</script>
"#;
    assert_eq!(
        reported(component),
        expected(&[
            ("fruit = branded", "'Fruit'."),
            ("text as Size", "'Size'."),
            ("ripe += 1", "'Fruit'."),
            ("ripe++", "'Fruit'."),
        ])
    );
}

/// typescript-eslint reads the enum off a type itself, so an intersection has
/// none, and a branded enum is reported even where its own enum is expected.
#[test]
fn a_branded_enum_is_reported_as_typescript_eslint_does() {
    if !corsa_available() {
        return;
    }
    let component = r#"<script setup lang="ts">
enum Single { Only }
enum Fruit { Apple, Banana }
enum Vegetable { Carrot }
declare const single: Single & { readonly brand: "single" };
declare const fruit: Fruit & { readonly brand: "fruit" };
declare const vegetable: Vegetable & { readonly brand: "vegetable" };
let only: Single;
only = single;
let picked: Fruit;
picked = fruit;
picked = vegetable;
void [only, picked];
</script>
"#;
    assert_eq!(
        reported(component),
        expected(&[
            ("only = single", "'Single'."),
            ("picked = fruit", "'Fruit'."),
            ("picked = vegetable", "'Fruit'."),
        ])
    );
}

#[test]
fn async_returns_compare_the_awaited_value() {
    if !corsa_available() {
        return;
    }
    let component = r#"<script setup lang="ts">
enum Fruit { Apple, Banana }
declare const counts: number[];
declare const fruits: Fruit[];
async function resolved(): Promise<Fruit> { return Promise.resolve(1 as number); }
async function kept(): Promise<Fruit> { return Promise.resolve(Fruit.Apple); }
async function listed(): Promise<Fruit[]> { return counts; }
async function same(): Promise<Fruit[]> { return fruits; }
async function mixed(): Promise<Fruit | number[]> { return counts; }
void [resolved, kept, listed, same, mixed];
</script>
"#;
    assert_eq!(
        reported(component),
        expected(&[
            ("return Promise.resolve(1 as number);", "'Fruit'."),
            ("return counts;", "'Fruit'."),
        ])
    );
}

/// `no-unsafe-return` loads the returned type and the function's returns, but
/// not the operands that make a returned value a bit flag.
#[test]
fn facts_of_other_rules_do_not_make_bit_flags_unsafe() {
    if !corsa_available() {
        return;
    }
    let component = r#"<script setup lang="ts">
enum Flags { A = 1, B = 2 }
function invert(): Flags { return ~Flags.A; }
function combine(): Flags { return Flags.A | Flags.B; }
const arrow = (): Flags => ~Flags.B;
let flags: Flags = ~Flags.A;
flags = Flags.A | Flags.B;
declare const count: number;
function loose(): Flags { return ~count; }
void [invert, combine, arrow, flags, loose];
</script>
"#;
    assert_eq!(
        reported_beside(
            component,
            &["type/no-unsafe-return", "type/no-unsafe-assignment"]
        ),
        expected(&[("return ~count;", "'Flags'.")])
    );
}
