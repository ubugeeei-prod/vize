# Pinned OXC parser source

Copied from official OXC commit `87e38f3270b00341695e02e8aaf681e9e985e4a3`
(tag `crates_v0.160.0`, oxc_parser 0.160.0):
https://github.com/oxc-project/oxc/tree/87e38f3270b00341695e02e8aaf681e9e985e4a3/crates/oxc_parser

The 0.142 (`fc702c1`) fork was moved to this revision with
`vp node tools/support/dependencies/rebase-oxc-fork.ts OXC_CLONE oxc_parser FROM TO`
and the Vize additions below re-applied on the upstream source.

The adjacent LICENSE is the exact upstream MIT license at the same revision.
Reproduce this source-copy commit with:

`vp node tools/support/dependencies/upstream-oxc-parser.ts VERIFIED_OXC_CLONE`

Following commits normalize standalone manifest dependencies and apply the
reviewed PURE recovery correction. Supporting OXC crates stay at the original
official pinned revision and share one AST/allocator/span identity.

Recursive array expressions and TypeScript tuple types preserve their entire
original parser bodies while using the existing pinned stacker stack-headroom
guard. The tuple guard also covers nested tuple descent reached by expression
type-argument speculation. No grammar, diagnostics or depth refusal is added.

Upstream 0.160 bounds speculative type-argument parsing itself: it caches failed
type-argument speculation per position and grammar context and rejects lists whose
`<` cannot close by a delimiter lookahead (`src/ts/type_arguments.rs`). The fork's
earlier failed-probe table and raw `>` probe are therefore dropped. The fuzz
reproducers in `tests/fuzz/regressions/l1_program/type-argument-*.*.input` stay under
the legacy TSX allocation ceiling.

Those caches are per opener, so distinct openers still re-parse the same failing
computed key of a nested type literal (the `js_ts_expression`
issue-10845/10407/10937/11053 family reached 42–54 MB of arena).
`src/speculation.rs` shares such failures, only inside an expression
type-argument probe and only once upstream's lookahead cache is allocated; the
table lives in that box, so the parser layout is unchanged. Ordinary parses run
one extra branch per computed key and per `import()`/`import.meta`, nothing
else. Keys hold the full grammar/lexer state plus sizes or revisions of every
table that survives a rewind; a key that writes any of them, including
upstream's failure caches, is not stored. Reuse replays the end token, trivia,
node-ID count and fatal error. `speculation::tests` compares complete Program and
expression packets with sharing disabled.

Vize publishes this unofficial fork as `vize_oxc_parser`, synchronized with the
Vize workspace version. Its Rust library remains `oxc_parser`, and consumers
use a direct `path` plus exact `version` dependency with the `package` alias.
This preserves the admission/observation APIs outside the repository without
relying on a root-only Cargo patch. The fork is published before its consumers;
Cargo replaces the local path with the registry identity for published crates.
Supporting Oxc crates retain the original pinned revision and registry version.
Upstream source retains its own formatting and lint policy; Vize's workspace
continues to compile and test the fork; its crate-level Clippy policy preserves
upstream style without changing first-party check commands.

The unpublished `upstream/forks/oxc_parser_compat` package re-exports this same fork
under the upstream package identity for transitive Git dependencies such as
`oxc_formatter::parse_for_format`. The repository patch retains parser safety
in those paths; published Vize consumers use the direct fork dependency and
do not rely on that patch. The adapter contains no parser implementation.

The original lexer now retains whether it decoded legacy numeric or string
literal spellings forbidden in a strict module. The private boolean follows
both lexer checkpoint/rewind paths and is exposed only from the immutable
original admitted Program observation. Ordinary ASTs, diagnostics and syntax
admission remain unchanged; the receipt does not certify general semantics.
Native setup eligibility consumes it without another source scan or AST walk.

The complete original array-element callback now uses direct pinned
`stacker = "=0.1.25"` with 512 KiB headroom and 4 MiB growth segments for the
authenticated Vize #7805 Program reproducer. Empty arrays leave the original
delimited list before that callback; nonempty arrays check each element,
including flat scalars and elisions. Token, grammar, recovery and diagnostic
work stay on the same parser. The complete original tuple body retains the
same guard, and so do type literals and formal-parameter initializers (a JS
method parameter re-enters an object literal there). These guards cover array,
tuple, type-literal and parameter-default descent only;
other recursive grammar paths, unsupported stacker targets and hostile-input
quotas remain separate. The original source is retained in the Program fuzz
regressions and seeded in all eight explicit source profiles.

Vize adds the direct original-source `parse_v_for_parameters()` goal for Patina
[#8849](https://github.com/ubugeeei-prod/vize/issues/8849). It reuses the pinned
lexer and formal-parameter parser while allowing Vue-only omitted tuple alias
positions. Original AST spans, regex/comment boundaries, complete-input checks,
and rest-last/trailing-comma errors remain under that parser; ordinary JavaScript
and `parse_slot_parameters()` explicitly keep elisions disabled. Focused parser
API tests and public native template-scope controls cover this fork addition.

Vize adds a framework-neutral host-embedded markup hook (`src/markup.rs`,
[#6858](https://github.com/ubugeeei-prod/vize/issues/6858)) for markup written
inside JS/TS. `Parser::parse_with_markup(grammar)` registers a `MarkupGrammar`;
the host hands it a JSX-position `<`, an `@` the grammar opens at an expression
or statement start, or an `@` at a function or arrow body, and keeps an empty
placeholder (fragment or body) with the region's span. `MarkupCursor` re-enters
the same parser for embedded expressions, statements, for-of heads, bindings,
parameters and tag type arguments. While a grammar is registered, a line-start `<tag` ends the previous
expression. Every hook site tests the associated constant `ParserConfig::MARKUP`,
which is `true` only for the private `MarkupParserConfig` that `parse_with_markup`
uses, so the hooks are compiled out of every other parse; `parse_with_markup`
never mints `ProgramObservation` admission. The hook sites are
`parse_jsx_expression`, the TSX `<` arm of `parse_assignment_expression_or_higher_impl`
(generic arrows keep their speculation), `parse_update_expression`, the primary operand
of `parse_binary_expression_or_higher`, `parse_statement_list_item`, `parse_function`,
`parse_arrow_function_body`, the binary-operator loop and expression type arguments,
plus `Lexer::seat`, `Source::position_at` and the `ParserConfig::MARKUP` constant.
`parse_with_markup` runs inside the parser's brand scope; the grammar reference is
re-lifetimed to the brand there (it receives only arena AST nodes, tokens, source text
and the arena). Carry the hooks on an upstream upgrade. The TSRX grammar itself lives in `vize_l1::markup::tsrx`; see
`docs/davinci/decisions/2026-11-09-6858-tsrx-markup-hook.md`.
