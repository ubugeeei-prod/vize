//! Every nesting cycle of the grammar must pass a stack guard.
//!
//! Unit tests build this crate with a small red zone and small segments, so an
//! unguarded cycle exhausts a segment within a few hundred levels. Each shape
//! nests one grammar cycle far past that, parses on a small thread, and must
//! produce exactly the program and diagnostics of a parse on a stack large
//! enough to never grow.

use oxc_allocator::Allocator;
use oxc_span::SourceType;

use crate::Parser;

const SMALL_STACK: usize = 128 * 1024;
const REFERENCE_STACK: usize = 1024 * 1024 * 1024;
const FORMAT_STACK: usize = 512 * 1024 * 1024;
const DEPTH: usize = 2_000;

struct Shape {
    name: &'static str,
    source_type: fn() -> SourceType,
    head: &'static str,
    open: &'static str,
    core: &'static str,
    close: &'static str,
    tail: &'static str,
}

const fn shape(
    name: &'static str,
    source_type: fn() -> SourceType,
    head: &'static str,
    open: &'static str,
    core: &'static str,
    close: &'static str,
    tail: &'static str,
) -> Shape {
    Shape { name, source_type, head, open, core, close, tail }
}

const SHAPES: &[Shape] = &[
    // Expressions.
    shape("parentheses", SourceType::mjs, "x = ", "(", "a", ")", ";"),
    shape("arrays", SourceType::mjs, "x = ", "[", "a", "]", ";"),
    shape("spread arrays", SourceType::mjs, "x = ", "[...", "a", "]", ";"),
    shape("objects", SourceType::mjs, "x = ", "{ a: ", "1", " }", ";"),
    shape("calls", SourceType::mjs, "x = ", "f(", "a", ")", ";"),
    shape("computed members", SourceType::mjs, "x = ", "a[", "b", "]", ";"),
    shape("templates", SourceType::mjs, "x = ", "`${", "a", "}`", ";"),
    shape("unary operators", SourceType::mjs, "x = ", "!", "a", "", ";"),
    shape("typeof operators", SourceType::mjs, "x = ", "typeof ", "a", "", ";"),
    shape("await operands", SourceType::mjs, "x = ", "await ", "a", "", ";"),
    shape("prefix updates", SourceType::mjs, "", "++", "a", "", ";"),
    shape("new callees", SourceType::mjs, "x = ", "new ", "a", "", ";"),
    shape("exponent chains", SourceType::mjs, "x = ", "a ** ", "a", "", ";"),
    shape("assignment chains", SourceType::mjs, "", "a = ", "b", "", ";"),
    shape("conditionals", SourceType::mjs, "x = ", "a ? ", "b", " : c", ";"),
    shape("simple arrows", SourceType::mjs, "x = ", "a => ", "a", "", ";"),
    shape("parenthesized arrows", SourceType::mjs, "x = ", "() => ", "a", "", ";"),
    shape("yield operands", SourceType::mjs, "function* g() { ", "yield ", "a", "", " }"),
    shape("function expressions", SourceType::mjs, "x = ", "function () { return ", "a", " }", ";"),
    shape("method parameter defaults", SourceType::mjs, "x = ", "{ a(b = ", "1", ") {} }", ";"),
    shape("class heritage", SourceType::mjs, "x = ", "class extends ", "a", " {}", ";"),
    shape("new arguments", SourceType::mjs, "x = ", "new a(", "b", ")", ";"),
    shape("import arguments", SourceType::mjs, "x = ", "import(", "a", ")", ";"),
    shape("optional calls", SourceType::mjs, "x = ", "a?.(", "b", ")", ";"),
    shape("tagged templates", SourceType::mjs, "x = ", "a`${", "b", "}`", ";"),
    shape("template middles", SourceType::mjs, "x = ", "`${a}${", "b", "}`", ";"),
    shape(
        "await outside async functions",
        SourceType::cjs,
        "function f() { x = ",
        "await ",
        "a",
        "",
        " }",
    ),
    shape("computed object keys", SourceType::mjs, "x = ", "{ [", "a", "]: 1 }", ";"),
    shape("getter bodies", SourceType::mjs, "x = ", "{ get a() { return ", "b", " } }", ";"),
    shape("arrow block bodies", SourceType::mjs, "x = ", "() => { return ", "a", " }", ";"),
    shape("arrow parameter defaults", SourceType::mjs, "x = ", "(a = ", "1", ") => 1", ";"),
    shape(
        "function parameter defaults",
        SourceType::mjs,
        "x = ",
        "function (a = ",
        "1",
        ") {}",
        ";",
    ),
    shape("class property initializers", SourceType::mjs, "x = ", "class { a = ", "1", " }", ";"),
    shape("static blocks", SourceType::mjs, "", "class A { static { ", "a;", " } }", ""),
    shape("JSX expression containers", SourceType::jsx, "x = ", "<a>{", "b", "}</a>", ";"),
    shape("array destructuring assignments", SourceType::mjs, "", "[", "a", "]", " = b;"),
    shape("object destructuring assignments", SourceType::mjs, "(", "{ a: ", "b", " }", " = c);"),
    shape("parenthesized assignment targets", SourceType::mjs, "", "(", "a", ")", " = b;"),
    // Statements and declarations.
    shape("blocks", SourceType::mjs, "", "{ ", "a;", " }", ""),
    shape("if statements", SourceType::mjs, "", "if (a) ", "b;", "", ""),
    shape("function declarations", SourceType::mjs, "", "function f() { ", "a;", " }", ""),
    shape("else branches", SourceType::mjs, "", "if (a) b; else ", "c;", "", ""),
    shape("for-in statements", SourceType::mjs, "", "for (a in b) ", "c;", "", ""),
    shape("for-of statements", SourceType::mjs, "", "for (a of b) ", "c;", "", ""),
    shape("while statements", SourceType::mjs, "", "while (a) ", "b;", "", ""),
    shape("do statements", SourceType::mjs, "", "do ", "a;", " while (b);", ""),
    shape("for statements", SourceType::mjs, "", "for (;;) ", "a;", "", ""),
    shape("with statements", SourceType::cjs, "", "with (a) ", "b;", "", ""),
    shape("labeled statements", SourceType::mjs, "", "l: ", "a;", "", ""),
    shape("switch cases", SourceType::mjs, "", "switch (a) { case 1: ", "b;", " }", ""),
    shape("try blocks", SourceType::mjs, "", "try { ", "a;", " } catch {}", ""),
    shape("array binding patterns", SourceType::mjs, "let ", "[", "a", "]", " = b;"),
    shape("object binding patterns", SourceType::mjs, "let ", "{ a: ", "b", " }", " = c;"),
    shape("namespaces", SourceType::ts, "", "namespace a { ", "b;", " }", ""),
    // Types.
    shape("type arguments", SourceType::ts, "type T = ", "A<", "b", ">", ";"),
    shape("expression type arguments", SourceType::ts, "x = ", "f<", "a", ">", "();"),
    shape("type literals", SourceType::ts, "type T = ", "{ a: ", "b", " }", ";"),
    shape("tuples", SourceType::ts, "type T = ", "[", "a", "]", ";"),
    shape("indexed access types", SourceType::ts, "type T = ", "a[", "b", "]", ";"),
    shape("parenthesized types", SourceType::ts, "type T = ", "(", "a", ")", ";"),
    shape("function types", SourceType::ts, "type T = ", "() => ", "a", "", ";"),
    shape("conditional types", SourceType::ts, "type T = ", "a extends b ? ", "c", " : d", ";"),
    shape("type operators", SourceType::ts, "type T = ", "keyof ", "a", "", ";"),
    shape("mapped types", SourceType::ts, "type T = ", "{ [K in ", "a", "]: 1 }", ";"),
    shape("type query arguments", SourceType::ts, "type T = ", "typeof a<", "b", ">", ";"),
    shape("constructor types", SourceType::ts, "type T = ", "new () => ", "a", "", ";"),
    shape(
        "function type parameters",
        SourceType::ts,
        "type T = ",
        "<T extends ",
        "a",
        ">() => b",
        ";",
    ),
    shape(
        "infer constraints",
        SourceType::ts,
        "type T = X extends ",
        "infer U extends ",
        "a",
        "",
        " ? 1 : 2;",
    ),
    shape("this type predicates", SourceType::ts, "type T = ", "this is ", "a", "", ";"),
    shape("asserts type predicates", SourceType::ts, "type T = ", "asserts a is ", "b", "", ";"),
    shape("nullable types", SourceType::ts, "type T = ", "? ", "a", "", ";"),
    shape("non-null types", SourceType::ts, "type T = ", "!", "a", "", ";"),
    shape("template literal types", SourceType::ts, "type T = ", "`${", "a", "}`", ";"),
    shape("type assertions", SourceType::ts, "x = ", "<a>", "b", "", ";"),
    shape(
        "slot signatures",
        SourceType::ts,
        "const slots = ",
        "defineSlots<{ default(ps = ",
        "1",
        "): void }>()",
        ";",
    ),
    // JSX.
    shape("JSX elements", SourceType::jsx, "x = ", "<a>", "b", "</a>", ";"),
    shape("JSX fragments", SourceType::jsx, "x = ", "<>", "b", "</>", ";"),
    shape("JSX attribute elements", SourceType::jsx, "x = ", "<a b=", "<c />", " />", ";"),
];

fn source(shape: &Shape) -> String {
    let mut text = String::from(shape.head);
    text.push_str(&shape.open.repeat(DEPTH));
    text.push_str(shape.core);
    text.push_str(&shape.close.repeat(DEPTH));
    text.push_str(shape.tail);
    text
}

/// Program, diagnostics and parser flags. Formatting recurses through the
/// whole tree, so it runs on its own large segment.
fn observe(text: &str, source_type: SourceType) -> String {
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, text, source_type).parse();
    stacker::grow(FORMAT_STACK, || {
        format!(
            "{:?}\n{:?}\n{:?}",
            parsed.program,
            parsed.diagnostics,
            (parsed.panicked, parsed.is_flow_language),
        )
    })
}

fn on_stack<T: Send + 'static>(size: usize, run: impl FnOnce() -> T + Send + 'static) -> T {
    std::thread::Builder::new().stack_size(size).spawn(run).unwrap().join().unwrap()
}

#[test]
fn every_nesting_cycle_keeps_the_reference_parse_on_a_small_stack() {
    for shape in SHAPES {
        let text = source(shape);
        let source_type = (shape.source_type)();
        let reference = {
            let text = text.clone();
            on_stack(REFERENCE_STACK, move || observe(&text, source_type))
        };
        let actual = on_stack(SMALL_STACK, move || observe(&text, source_type));
        assert!(actual == reference, "{}", shape.name);
    }
}
