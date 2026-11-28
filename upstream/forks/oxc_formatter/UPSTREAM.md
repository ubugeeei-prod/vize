# Pinned OXC formatter source

The source and MIT license were copied from official OXC commit
`87e38f3270b00341695e02e8aaf681e9e985e4a3` (tag `crates_v0.160.0`,
oxc_formatter 0.79.0):
https://github.com/oxc-project/oxc/tree/87e38f3270b00341695e02e8aaf681e9e985e4a3/crates/oxc_formatter

The source-only import is a separate commit; the local changes below are
applied on top of it.

The standalone manifest gives this unofficial fork the package name
`vize_oxc_formatter` and retains the Rust library name `oxc_formatter`.
Like the original formatter, its formatter core and Vize's glyph crate, it is
unpublished. Official CLI/native releases build it as a workspace dependency.
It depends directly on the existing Vize parser; every supporting OXC crate
retains the original revision and shared AST/allocator/span identity.
The adjacent LICENSE retains the complete original MIT notice. The local
rustfmt configuration and crate-level Clippy policy preserve upstream style.
Upstream fixture-generator build dependencies are omitted because the upstream
fixture tree is not imported; Vize's public API/CLI and differential suites
exercise the fork.

The earlier backports of official OXC commits
`7f350d166ff5b3d460c27c2eac7dd28123e7ba8c` (unary comment parentheses) and
`ca1ba71595d175da6b3b44b6100e09bfaa66f8e1` (typed last-argument arrows) are
part of the pinned revision and no longer carried.

## Unary comment operand group

The local adaptation in `print/binary_like_expression.rs` retains an
independent group around the flattened binary/logical operand body when the
unary supplies comment parentheses, so a required nested logical group does not
inherit a trailing comment's forced line break
(`!(\n  (left || right) && other\n  // trailing\n)`). The public control retains
its independently authored whole output, also confirmed with Prettier 3.9.6;
inline operand comments and long chains still break where required.

## Parsed directive expression layout

The local `lib.rs` entry `format_unary_argument` formats the retained argument
of one unary-expression statement. It accepts the existing
`parse_for_format` result and keeps the Program, ExpressionStatement and
UnaryExpression parents on the stack with their original spans, so comment
formatting sees the same ancestors. There is no new parser pass or output-text
rewrite. Glyph uses it for unary, binary, logical, nullish-coalescing and
member directive values so every value consumes its actual attribute
indentation budget. This special-purpose entry is a local adaptation rather
than an upstream backport.

## Verbatim host spans

`format_program_with_verbatim_spans` is `format_program` with a list of host
nodes an embedding grammar owns (TSRX markup regions): an empty JSX fragment or
function body whose span is listed prints its source text through
`FormatSuppressedNode`, the printer an `oxfmt-ignore` comment selects
(`AnyJsxTagWithChildren` in `print/jsx/element.rs`, and the `FunctionBody`
writer in `print/function.rs` after its head/body separator and comments). The
sorted list lives on `JsFormatContext` (`formatter/context.rs`); the generated
node dispatch is unchanged and with no spans listed the check is one length
test. `format_parse_options` exposes the options `parse_for_format` uses, so a
caller that registers a markup grammar on the parser builds the same AST.

## Generic arrow disambiguation comma

`print/type_parameters.rs` keeps the comma in `<T,>() => ..` for every source
whose extension is not known to be `.ts`, including a source without an
extension. Upstream 0.160 decides it from the JSX grammar and `.mts`/`.cts`
instead, which drops the comma for an extensionless TypeScript source. Prettier
3.10.1 keeps the comma when it is given no file path, so the earlier policy is
retained.
