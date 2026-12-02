# Literal style frontend producer and focused reference protocol

The candidate source is `1103bcc1380beb77c2cd81fd94d069addf876db1`, tree
`adf42671fa25558cf0104fb17015809bbdfd9edc`, directly based on audited
`609a688ae09c01a52a3c2ffa22c2acef742691d1`. Its complete inverse reconstructs
base tree `f3acb5eab85933160eafb049f044261ac3e4e519`; the inverse patch SHA256
is `2ddf271c3b64b82b8512b471bbcdd6a8255eda1aa6c6261b70fdba27f5e714d3`.
The earlier `6b5323eb47d68345e7f7c2c9678b3890ace7ba23` remains immutable and
is superseded rather than relabeled.

All original dialect selection, grammar traversal, admission, evaluation
refusals and indentation checks live in `vize_l1_to_l2::style`. Atelier calls
`lower_literal_preprocessor_style` explicitly. L2 stores finalized neutral
expanded rules in `EndScopedRuleProgram`: its checked constructor validates
only suffix-scope suitability of the finished CSS selectors and source-range
ownership. Its fields are private, its readers are immutable, and only that
validated owner implements the existing sealed scope trait. L2 receives no
original style tree or dialect. L3 and L4 receive no new input-specific code.

The old SCSS APIs, helper bytes, behavior and existing L2 placement remain
unchanged, as do all L4 files and all four audited lockfiles. The old SCSS
placement remains compatibility debt; this candidate does not copy that
placement into the new producer. The bounded frontend keeps its own private
syntax predicates so preserving the existing SCSS API requires no facade or
change to its published ownership.

The neutral checked constructor adds another walk over finalized selectors
and property ranges before publishing a result. The producer also retains
its selector/value vectors and the original observation. Copy, allocation,
wall-time, instruction and RSS effects have not been measured. This protocol
establishes correctness/reference contracts only and permits no performance,
default-switch, complete-input, deletion or release claim.

## One focused protocol

The typed protocol and complete report shape are in
`crates/vize_atelier_sfc/tests/preprocessor_products/protocol.ts`. It performs
no execution. The provider pins below were read from the actual npm registry
version records; SCSS and indented Sass deliberately select two syntax modes
of the same Dart Sass distribution.

| Input provider | Published distribution | Syntax |
| --- | --- | --- |
| SCSS | `sass@1.108.1` | `scss`, expanded output |
| Sass | `sass@1.108.1` | `indented`, expanded output |
| Less | `less@4.2.0` | normal Less render, no plugins/import providers |
| Stylus | `stylus@0.64.0` | normal Stylus render, no plugins/import providers |

Exact tarball URLs and SHA512 integrities are mandatory protocol fields.
Resolve the complete provider dependency closure into a separate reference
directory, retain its generated package lock and verify every downloaded
archive's integrity. Repository lockfiles remain unchanged. Any dependency
closure change requires a new reviewed reference bundle before native runs.

Before the hosted native run, freeze the nine authored input rows, their
whole-file/block bytes and SHA256 values, the complete independent provider
outputs/warnings/errors and their hashes, and the provider installation
manifest. Candidate output cannot construct this bundle. Provider failures
are failures; unsupported native rows remain typed refusals and do not enter
the positive reference roster.

The nine positive spellings are `scss`, `SCSS`, `sass`, `Sass`, `less`, `LESS`,
`stylus`, `styl` and braced `STYL`. Require exactly two SCSS, two Sass, two
Less and three Stylus rows. Retain every raw CSS output and compare the entire
ordered rule/declaration vector from pinned `postcss@8.5.6`, including
selector, property, value and `important`, with no dropped declarations or
reordered rows. Freeze that parser distribution/closure in the same bundle
before execution. Exact native CSS, scoped/trimmed output, all twelve range
pairs per row and the complete source map separately match the authored
contracts in `preprocessor_products.rs`; formatter whitespace differences in
upstream raw CSS do not replace those native byte contracts. The PostCSS
tarball URL and actual registry SHA512 integrity are also pinned in the typed
protocol; retain its complete dependency closure in the reference bundle.

The report consumer must parse external JSON as `unknown`, reject missing or
extra fields and malformed nested values before narrowing, verify all source,
protocol, bundle and lock hashes, reject duplicate/missing/reordered row IDs,
and enforce both minimum and maximum counts from the typed protocol. The
complete provider and native warning/error/refusal vectors must match their
frozen expectations. Unknown errors or provider output cannot be accepted
with a cast, baseline rewrite, retry, skip or tolerance. The executable driver
and reference bundle require review before dispatch; neither exists as a
claimed completed qualification in this source change.

## Existing and new native contracts

Use the existing hosted Rust toolchain and `ci-opt` profile, with `--locked`:

```sh
cargo test --locked --profile ci-opt -p vize_atelier_sfc --features original-preprocessor-products,original-scss-products --test preprocessor_products --test scss_products
cargo test --locked --profile ci-opt -p vize_l2 --features end-scoped-rule-program --test end_scoped_rule_program
cargo test --locked --profile ci-opt -p vize_l2 --features end-scoped-rule-program --doc EndScopedRuleProgram
```

The existing `scss_products` target registers five test functions: two
ordinary functions must pass, and its three pre-existing explicitly ignored
corpus/grammar/performance functions remain reported as ignored. This focused
protocol does not count those three as executed qualification. The existing
ordinary refusal test retains all fifteen original unsupported suffix rows.

The new `preprocessor_products` target has five ordinary test functions.
Their positive totals are nine rows, 36 rule runs, 36 properties, 108 original
links, nine full-file source maps, nine scoped outputs and nine trimmed scoped
outputs. Their negative totals are four exact value refusals, twenty
evaluation/order/comment refusals, four exact indentation refusals, four
incomplete refusals, four interpolation refusals and one plain-CSS language
refusal. Whole-program refusal preserves independent original observations.

The new neutral target has two ordinary test functions: five accepted
finalized-selector rows, ten rejected selector rows and three rejected
provenance rows. One new compile-fail documentation test verifies that the
validated storage has no public mutation bypass. Totals for the commands
above are nine ordinary passes, three existing ignored functions and one
compile-fail pass; each target must report its own positive counts.

No native test or reference run is reported as passed here. Rustfmt, source
diff checks, old-SCSS/L4 byte preservation and exact inverse restoration were
checked without a Rust build. The all-product gates #11550, #11551, #11552 and
#11553 remain open until complete integration, differential evidence and a
published release satisfy their actual requirements.
